"""Build the georeferenced Rabat-Salé, Bou Regreg & Maâmora level in Unreal Engine 5.8
using Cesium for Unreal and Google Photorealistic 3D Tiles.

Run headless via Scripts/build_and_launch.ps1 or:
    "C:\\Program Files\\Epic Games\\UE_5.8\\Engine\\Binaries\\Win64\\UnrealEditor-Cmd.exe" ^
        prototypes\\sale-chronicles\\SaleChronicles.uproject ^
        -ExecutePythonScript=prototypes\\sale-chronicles\\Scripts\\build_sale_world.py ^
        -unattended -nopause -nosplash -nullrhi -stdout
"""

import json
import math
import os
import traceback

import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(HERE, ".."))
DATA_PATH = os.path.join(PROJECT_DIR, "Data", "sale_chronicles_world.json")
TILES_CFG_PATH = os.path.join(PROJECT_DIR, "Data", "tiles_config.json")
LOG_PATH = os.path.join(HERE, "build_sale.log")

CONTENT_ROOT = "/Game/SaleChronicles"
LEVEL_PATH = CONTENT_ROOT + "/Lvl_SaleRabatWorld"
MAT_ROOT = CONTENT_ROOT + "/Materials"
TAG = "[SaleChronicles]"


def say(*parts):
    msg = f"{TAG} " + " ".join(str(p) for p in parts)
    unreal.log(msg)
    with open(LOG_PATH, "a", encoding="utf-8") as fh:
        fh.write(msg + "\n")


def llh_to_unreal_fallback(origin_lat, origin_lon, origin_h, lat, lon, h):
    """Local ENU tangent-plane approximation (Unreal X=East, Y=South, Z=Up in cm)
    used only if CesiumGeoreference conversion method is unavailable."""
    r_earth = 6378137.0
    lat0_rad = math.radians(origin_lat)
    d_lat = math.radians(lat - origin_lat)
    d_lon = math.radians(lon - origin_lon)
    east_m = d_lon * r_earth * math.cos(lat0_rad)
    north_m = d_lat * r_earth
    up_m = h - origin_h
    # Cesium for Unreal default UE frame: +X = East, +Y = South (-North), +Z = Up, 1m = 100cm
    return unreal.Vector(east_m * 100.0, -north_m * 100.0, up_m * 100.0)


def llh_to_unreal(georef, origin, lat, lon, h):
    if georef is not None:
        for fn_name in (
            "transform_longitude_latitude_height_position_to_unreal",
            "inaccurate_transform_longitude_latitude_height_to_unreal",
        ):
            fn = getattr(georef, fn_name, None)
            if fn is not None:
                try:
                    pos = fn(unreal.Vector(lon, lat, h))
                    return unreal.Vector(pos.x, pos.y, pos.z)
                except Exception as exc:
                    say(f"georef.{fn_name} failed ({exc}), trying fallback")
    return llh_to_unreal_fallback(
        origin["latitude"], origin["longitude"], origin["height_meters"], lat, lon, h
    )


def make_emissive_material(name, rgb, emissive_strength=18.0, roughness=0.25):
    asset_path = f"{MAT_ROOT}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(asset_path):
        return unreal.load_asset(asset_path)

    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, MAT_ROOT, unreal.Material, unreal.MaterialFactoryNew()
    )
    mel = unreal.MaterialEditingLibrary

    col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -600, -100)
    col.set_editor_property("constant", unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1.0))

    strength = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -600, 140)
    strength.set_editor_property("r", float(emissive_strength))

    mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -320, 40)
    mel.connect_material_expressions(col, "", mul, "A")
    mel.connect_material_expressions(strength, "", mul, "B")

    rough = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -320, 260)
    rough.set_editor_property("r", float(roughness))

    mel.connect_material_property(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(mul, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)

    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def make_stone_material(name, rgb):
    asset_path = f"{MAT_ROOT}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(asset_path):
        return unreal.load_asset(asset_path)

    mat = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, MAT_ROOT, unreal.Material, unreal.MaterialFactoryNew()
    )
    mel = unreal.MaterialEditingLibrary
    col = mel.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -500, 0)
    col.set_editor_property("constant", unreal.LinearColor(rgb[0], rgb[1], rgb[2], 1.0))
    rough = mel.create_material_expression(mat, unreal.MaterialExpressionConstant, -500, 200)
    rough.set_editor_property("r", 0.78)

    mel.connect_material_property(col, "", unreal.MaterialProperty.MP_BASE_COLOR)
    mel.connect_material_property(rough, "", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def safe_set_prop(obj, prop, val):
    try:
        obj.set_editor_property(prop, val)
        return True
    except Exception as exc:
        say(f"  prop {prop} skipped on {obj.get_name()}: {exc}")
        return False


def try_spawn_blueprint(eas, bp_path, loc=None, rot=None):
    loc = loc or unreal.Vector(0, 0, 0)
    rot = rot or unreal.Rotator(0, 0, 0)
    cls = unreal.EditorAssetLibrary.load_blueprint_class(bp_path)
    if cls is None:
        return None
    return eas.spawn_actor_from_class(cls, loc, rot)


def build():
    if os.path.exists(LOG_PATH):
        os.remove(LOG_PATH)

    say("Starting Salé Chronicles world build...")
    with open(DATA_PATH, "r", encoding="utf-8") as fh:
        world_data = json.load(fh)
    with open(TILES_CFG_PATH, "r", encoding="utf-8") as fh:
        tiles_cfg = json.load(fh)

    eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)

    if not les.new_level(LEVEL_PATH):
        raise RuntimeError(f"{TAG} Failed to create level {LEVEL_PATH}")
    say("Created clean level:", LEVEL_PATH)

    origin = world_data["georeference_origin"]

    # ---- 1. Cesium Georeference anchored on Bou Regreg Mouth (Rabat-Salé)
    georef = None
    georef_cls = getattr(unreal, "CesiumGeoreference", None)
    if georef_cls is not None:
        georef = eas.spawn_actor_from_class(georef_cls, unreal.Vector(0, 0, 0))
        georef.set_actor_label("CesiumGeoreference_BouRegreg")
        safe_set_prop(georef, "origin_latitude", float(origin["latitude"]))
        safe_set_prop(georef, "origin_longitude", float(origin["longitude"]))
        safe_set_prop(georef, "origin_height", float(origin["height_meters"]))
        say(
            f"Spawned CesiumGeoreference at lat={origin['latitude']}, "
            f"lon={origin['longitude']}, h={origin['height_meters']}"
        )
    else:
        say("WARNING: CesiumGeoreference class not found. Is CesiumForUnreal enabled?")

    # ---- 2. Cesium Credit System (optional; Cesium3DTileset auto-spawns one at runtime if absent)
    credit = try_spawn_blueprint(eas, "/CesiumForUnreal/CesiumCreditSystemBP")
    if credit is not None:
        credit.set_actor_label("CesiumCreditSystem")
        say("Spawned CesiumCreditSystemBP")
    else:
        say("CesiumCreditSystemBP not spawned directly (Cesium will manage credits automatically)")

    # ---- 3. CesiumSunSky (or fallback DirectionalLight + SkyAtmosphere)
    sun_sky = try_spawn_blueprint(eas, "/CesiumForUnreal/CesiumSunSky")
    if sun_sky is not None:
        sun_sky.set_actor_label("CesiumSunSky_RabatSale")
        safe_set_prop(sun_sky, "solar_time", 16.5)  # Warm golden Atlantic afternoon
        safe_set_prop(sun_sky, "time_zone", 1.0)    # Morocco UTC+1
        safe_set_prop(sun_sky, "month", 6)
        safe_set_prop(sun_sky, "day", 21)
        say("Spawned CesiumSunSky (golden afternoon over Rabat-Salé)")
    else:
        say("CesiumSunSky blueprint not found; spawning standard SkyAtmosphere + Sun")
        sun = eas.spawn_actor_from_class(
            unreal.DirectionalLight, unreal.Vector(0, 0, 1000), unreal.Rotator(-32, 235, 0)
        )
        sun.set_actor_label("SunLight_RabatSale")
        safe_set_prop(sun.root_component, "intensity", 8.0)
        eas.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0)).set_actor_label(
            "SkyAtmosphere_RabatSale"
        )
        skylight = eas.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 500))
        skylight.set_actor_label("SkyLight_RabatSale")
        safe_set_prop(skylight.root_component, "real_time_capture", True)

    fog = eas.spawn_actor_from_class(unreal.ExponentialHeightFog, unreal.Vector(0, 0, 0))
    fog.set_actor_label("CoastalMist_BouRegreg")
    safe_set_prop(fog.component, "fog_density", 0.0025)
    safe_set_prop(fog.component, "fog_height_falloff", 0.25)

    # ---- 4. Google Photorealistic 3D Tiles (via Cesium3DTileset)
    tileset_cls = getattr(unreal, "Cesium3DTileset", None)
    if tileset_cls is not None:
        tileset = eas.spawn_actor_from_class(tileset_cls, unreal.Vector(0, 0, 0))
        tileset.set_actor_label("GooglePhotorealistic3DTiles_RabatSale")
        safe_set_prop(tileset, "create_physics_meshes", True)
        safe_set_prop(tileset, "maximum_screen_space_error", 12.0)

        google_key = (tiles_cfg.get("google_maps_api_key") or "").strip()
        ion_token = (tiles_cfg.get("cesium_ion_access_token") or "").strip()
        ion_asset_id = int(tiles_cfg.get("ion_asset_id") or 2275207)

        source_enum = getattr(unreal, "ETilesetSource", None)
        if google_key:
            if source_enum is not None:
                safe_set_prop(tileset, "tileset_source", source_enum.FROM_URL)
            url = f"https://tile.googleapis.com/v1/3dtiles/root.json?key={google_key}"
            safe_set_prop(tileset, "url", url)
            say("Configured Cesium3DTileset with direct Google Maps Platform 3D Tiles API key")
        else:
            if source_enum is not None:
                safe_set_prop(tileset, "tileset_source", source_enum.FROM_CESIUM_ION)
            safe_set_prop(tileset, "ion_asset_id", ion_asset_id)
            if ion_token:
                safe_set_prop(tileset, "ion_access_token", ion_token)
                say(f"Configured Cesium3DTileset with Cesium ion asset {ion_asset_id} + token")
            else:
                say(
                    f"Configured Cesium3DTileset for Cesium ion asset {ion_asset_id} "
                    "(run Scripts\\set_tiles_key.ps1 or sign into Cesium ion panel in Editor)"
                )
    else:
        say("WARNING: Cesium3DTileset class not found.")

    # ---- 5. Era Materials & Stylized Post Process
    era_lookup = {e["id"]: e for e in world_data["eras"]}
    era_mats = {}
    for era in world_data["eras"]:
        era_mats[era["id"]] = make_emissive_material(
            f"M_Beacon_{era['id']}", era["beacon_color_rgb"], emissive_strength=22.0
        )
    sandstone_mat = make_stone_material("M_KasbahSandstone", [0.76, 0.62, 0.44])
    rift_mat = make_emissive_material("M_ChronoRiftRing", [0.15, 0.88, 1.0], emissive_strength=30.0)

    ppv = eas.spawn_actor_from_class(unreal.PostProcessVolume, unreal.Vector(0, 0, 0))
    ppv.set_actor_label("PPV_StylizedAtmosphere")
    safe_set_prop(ppv, "unbound", True)

    # ---- 6. Spawn Georeferenced Historical Landmark Beacons (Before, During, After + Maâmora)
    cylinder_mesh = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cylinder.Cylinder")
    sphere_mesh = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Sphere.Sphere")
    cube_mesh = unreal.EditorAssetLibrary.load_asset("/Engine/BasicShapes/Cube.Cube")

    landmark_positions = {}
    for lm in world_data["landmarks"]:
        pos = llh_to_unreal(georef, origin, lm["latitude"], lm["longitude"], lm["height_meters"])
        landmark_positions[lm["id"]] = pos
        era_id = lm["era_id"]
        era_info = era_lookup[era_id]
        mat = era_mats[era_id]
        folder = f"Landmarks/{era_info['index']}_{era_id}"

        # Tall vertical Assassin's Creed / Sea of Thieves synchronization light pillar
        pillar = eas.spawn_actor_from_class(
            unreal.StaticMeshActor, unreal.Vector(pos.x, pos.y, pos.z + 9000.0)
        )
        pillar.set_actor_label(f"Beacon_{lm['order']:02d}_{lm['id']}")
        pillar.set_folder_path(folder)
        pillar.static_mesh_component.set_static_mesh(cylinder_mesh)
        pillar.static_mesh_component.set_material(0, mat)
        pillar.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        pillar.set_actor_scale3d(unreal.Vector(2.2, 2.2, 180.0))  # ~180 m visible beacon beam

        # Glowing relic orb hovering at landmark height
        orb = eas.spawn_actor_from_class(
            unreal.StaticMeshActor, unreal.Vector(pos.x, pos.y, pos.z + 350.0)
        )
        orb.set_actor_label(f"Relic_{lm['order']:02d}_{lm['id']}")
        orb.set_folder_path(folder)
        orb.static_mesh_component.set_static_mesh(sphere_mesh)
        orb.static_mesh_component.set_material(0, mat)
        orb.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
        orb.set_actor_scale3d(unreal.Vector(4.5, 4.5, 4.5))

        # Floating 3D label visible above the landmark
        txt = eas.spawn_actor_from_class(
            unreal.TextRenderActor,
            unreal.Vector(pos.x, pos.y, pos.z + 2400.0),
            unreal.Rotator(0.0, 180.0, 0.0),
        )
        txt.set_actor_label(f"Label_{lm['order']:02d}_{lm['id']}")
        txt.set_folder_path(folder)
        tr = txt.text_render
        tr.set_text(f"[{era_info['year_label']}]\n{lm['name']}\n{lm['challenge_title']}")
        tr.set_world_size(240.0)
        tr.set_horizontal_alignment(unreal.HorizTextAligment.EHTA_CENTER)
        c = era_info["beacon_color_rgb"]
        tr.set_text_render_color(
            unreal.Color(int(c[0] * 255), int(c[1] * 255), int(c[2] * 255), 255)
        )

        say(
            f"Placed landmark #{lm['order']} {lm['name']} "
            f"({lm['latitude']}, {lm['longitude']}) -> UE({pos.x:.0f}, {pos.y:.0f}, {pos.z:.0f})"
        )

    # ---- 7. Glowing Aqueduct Trail breadcrumbs from Bab El Mrissa -> Salé Aqueduct -> Maâmora Springs
    trail_ids = ["lm_bab_el_mrissa", "lm_sale_aqueduct", "lm_maamoura_springs"]
    trail_mat = era_mats["era_3_post_corsair_maamoura"]
    crumb_idx = 0
    for a_id, b_id in zip(trail_ids, trail_ids[1:]):
        pa = landmark_positions[a_id]
        pb = landmark_positions[b_id]
        steps = 8
        for s in range(1, steps):
            t = s / float(steps)
            p = unreal.Vector(
                pa.x + (pb.x - pa.x) * t,
                pa.y + (pb.y - pa.y) * t,
                pa.z + (pb.z - pa.z) * t + 600.0,
            )
            crumb_idx += 1
            crumb = eas.spawn_actor_from_class(unreal.StaticMeshActor, p)
            crumb.set_actor_label(f"AqueductTrail_{crumb_idx:02d}")
            crumb.set_folder_path("Landmarks/3_era_3_post_corsair_maamoura/AqueductTrail")
            crumb.static_mesh_component.set_static_mesh(sphere_mesh)
            crumb.static_mesh_component.set_material(0, trail_mat)
            crumb.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
            crumb.set_actor_scale3d(unreal.Vector(3.0, 3.0, 3.0))
    say(f"Placed {crumb_idx} Aqueduct -> Maâmora trail markers")

    # ---- 8. Kasbah Overlook Chrono-Rift Launch Pad + PlayerStart (safe spawn while 3D tiles load)
    start_pos = landmark_positions["lm_kasbah_udayas"]
    # Raise slightly above Kasbah cliff terrace so player always clears the 3D tiles roof/terrace
    pad_pos = unreal.Vector(start_pos.x, start_pos.y, start_pos.z + 1800.0)

    pad = eas.spawn_actor_from_class(unreal.StaticMeshActor, pad_pos)
    pad.set_actor_label("Kasbah_ChronoRift_Platform")
    pad.set_folder_path("Gameplay/Spawn")
    pad.static_mesh_component.set_static_mesh(cylinder_mesh)
    pad.static_mesh_component.set_material(0, sandstone_mat)
    pad.set_actor_scale3d(unreal.Vector(14.0, 14.0, 0.5))

    ring = eas.spawn_actor_from_class(
        unreal.StaticMeshActor, unreal.Vector(pad_pos.x, pad_pos.y, pad_pos.z + 35.0)
    )
    ring.set_actor_label("Kasbah_ChronoRift_Seal")
    ring.set_folder_path("Gameplay/Spawn")
    ring.static_mesh_component.set_static_mesh(cylinder_mesh)
    ring.static_mesh_component.set_material(0, rift_mat)
    ring.static_mesh_component.set_collision_enabled(unreal.CollisionEnabled.NO_COLLISION)
    ring.set_actor_scale3d(unreal.Vector(14.6, 14.6, 0.12))

    # Orient PlayerStart looking NE across the Bou Regreg toward Borj Adoumoue & Salé
    ps = eas.spawn_actor_from_class(
        unreal.PlayerStart,
        unreal.Vector(pad_pos.x, pad_pos.y, pad_pos.z + 160.0),
        unreal.Rotator(0.0, -45.0, 0.0),
    )
    ps.set_actor_label("PlayerStart_KasbahOverlook")
    ps.set_folder_path("Gameplay/Spawn")
    say("Placed Kasbah Chrono-Rift Launch Pad and PlayerStart")

    # ---- 9. Cinematic Vista Cameras for quick inspection in Editor
    vistas = [
        ("Cam_01_BouRegregEstuary", 34.0355, -6.8460, 260.0, -18.0, 12.0),
        ("Cam_02_KasbahAndSale", 34.0315, -6.8375, 110.0, -14.0, -35.0),
        ("Cam_03_BabElMrissa", 34.0345, -6.8270, 95.0, -22.0, -38.0),
        ("Cam_04_MaamouraSprings", 34.0460, -6.7660, 180.0, -20.0, -22.0),
    ]
    for name, lat, lon, h, pitch, yaw in vistas:
        cpos = llh_to_unreal(georef, origin, lat, lon, h)
        cam = eas.spawn_actor_from_class(
            unreal.CameraActor, cpos, unreal.Rotator(pitch, yaw, 0.0)
        )
        cam.set_actor_label(name)
        cam.set_folder_path("Cameras")
    say(f"Placed {len(vistas)} georeferenced vista cameras")

    # ---- 10. Save level & assets
    les.save_current_level()
    unreal.EditorAssetLibrary.save_directory(CONTENT_ROOT, only_if_is_dirty=False, recursive=True)
    say("SUCCESS! Saved level:", LEVEL_PATH)


if __name__ == "__main__":
    try:
        build()
    except Exception as exc:
        say("FATAL ERROR:", exc)
        say(traceback.format_exc())
        raise
