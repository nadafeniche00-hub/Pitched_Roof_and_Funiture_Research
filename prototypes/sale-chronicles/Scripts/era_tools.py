"""Interactive Editor helper for Salé Chronicles (run inside Unreal Editor's Python console).

Examples in UE5 Output Log (Python mode):
    import sys; sys.path.append(r"c:\\Users\\nadaf\\Desktop\\Pitched_Roof_and_Furniture\\prototypes\\sale-chronicles\\Scripts")
    import era_tools
    era_tools.list_landmarks()
    era_tools.teleport_to("bab_el_mrissa")
    era_tools.teleport_to("maamoura")
    era_tools.switch_era(2)   # 0=Present, 1=Pre-Corsair, 2=Corsair Golden Age, 3=Post-Corsair & Maâmora
"""

import json
import math
import os

import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.normpath(os.path.join(HERE, "..", "Data", "sale_chronicles_world.json"))


def _load_data():
    with open(DATA_PATH, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _find_actor_by_class(cls_name):
    eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for a in eas.get_all_level_actors():
        if a.get_class().get_name() == cls_name or cls_name in a.get_actor_label():
            return a
    return None


def _llh_to_unreal(origin, lat, lon, h):
    georef = _find_actor_by_class("CesiumGeoreference")
    if georef is not None:
        fn = getattr(georef, "transform_longitude_latitude_height_position_to_unreal", None)
        if fn is not None:
            pos = fn(unreal.Vector(lon, lat, h))
            return unreal.Vector(pos.x, pos.y, pos.z)
    r_earth = 6378137.0
    lat0_rad = math.radians(origin["latitude"])
    east_m = math.radians(lon - origin["longitude"]) * r_earth * math.cos(lat0_rad)
    north_m = math.radians(lat - origin["latitude"]) * r_earth
    return unreal.Vector(east_m * 100.0, -north_m * 100.0, (h - origin["height_meters"]) * 100.0)


def list_landmarks():
    data = _load_data()
    print("=== SALÉ CHRONICLES LANDMARKS ===")
    for lm in data["landmarks"]:
        print(f"  #{lm['order']} [{lm['era_id']}] {lm['id']} -> {lm['name']} ({lm['latitude']}, {lm['longitude']})")


def teleport_to(query, move_player_start=True, height_offset_m=80.0):
    """Move the Editor viewport camera (and optionally PlayerStart) to any landmark by partial id or name."""
    data = _load_data()
    q = query.lower()
    match = None
    for lm in data["landmarks"]:
        if q in lm["id"].lower() or q in lm["name"].lower():
            match = lm
            break
    if match is None:
        print(f"[SaleChronicles] No landmark matching '{query}'. Call list_landmarks() to see options.")
        return

    pos = _llh_to_unreal(data["georeference_origin"], match["latitude"], match["longitude"], match["height_meters"])
    cam_pos = unreal.Vector(pos.x - 14000.0, pos.y + 14000.0, pos.z + height_offset_m * 100.0)
    cam_rot = unreal.Rotator(-22.0, -45.0, 0.0)

    les = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    les.set_level_viewport_camera_info(cam_pos, cam_rot)

    if move_player_start:
        ps = _find_actor_by_class("PlayerStart")
        if ps is not None:
            ps.set_actor_location(unreal.Vector(pos.x, pos.y, pos.z + 2500.0), False, False)

    print(f"[SaleChronicles] Teleported to #{match['order']} {match['name']}")
    print(f"  Challenge: {match['challenge_title']} — {match['challenge_objective']}")
    print(f"  Codex: {match['codex_entry']}")


def switch_era(era_index):
    """Shift sun lighting and active era presentation (0=Present, 1=Pre-Corsair, 2=Corsair, 3=Maâmora Finale)."""
    data = _load_data()
    eras = data["eras"]
    if era_index < 0 or era_index >= len(eras):
        print(f"[SaleChronicles] Era index must be 0..{len(eras)-1}")
        return
    era = eras[era_index]
    sun = _find_actor_by_class("CesiumSunSky")
    if sun is not None:
        try:
            sun.set_editor_property("solar_time", float(era["solar_time_hour"]))
        except Exception as exc:
            print(f"[SaleChronicles] Could not update solar_time: {exc}")
    else:
        dir_light = _find_actor_by_class("SunLight_RabatSale")
        if dir_light is not None:
            # Map solar_time_hour (6..19) to dramatic pitch/yaw over Rabat-Salé
            pitch_map = {0: -52.0, 1: -22.0, 2: -12.0, 3: -28.0}
            yaw_map = {0: 195.0, 1: 110.0, 2: 260.0, 3: 235.0}
            dir_light.set_actor_rotation(
                unreal.Rotator(pitch_map.get(era_index, -32.0), yaw_map.get(era_index, 235.0), 0.0),
                False,
            )

    print(f"=== ERA {era['index']}: {era['name']} ({era['year_label']}) ===")
    print(f"  Mood: {era['atmosphere_mood']}")
    print(f"  Story: {era['summary']}")
