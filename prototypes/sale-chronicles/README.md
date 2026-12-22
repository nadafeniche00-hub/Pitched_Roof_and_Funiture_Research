# Salé Chronicles — Echoes of the Bou Regreg & Maâmora

An **Assassin's Creed × Sea of Thieves** historical time-travel action-adventure set across **modern and historical Rabat, Salé, the Bou Regreg estuary, and the Maâmora Forest**, built in **Unreal Engine 5.8** with **Cesium for Unreal** and **Google Photorealistic 3D Tiles**.

## Concept & Story Arc
A modern visitor exploring the cliffs between the **Kasbah of the Udayas** and **Salé** accidentally triggers an ancient Andalusian-Marinid stone seal and gets pulled into Salé's timeline. Trapped outside the present, they must complete challenges across every chapter of Salé's history to reopen the rift home:

1. **Prologue — Present Day (2026 CE):** Modern Rabat–Salé streamed live via **Google Photorealistic 3D Tiles**. Explore the Bou Regreg estuary and awaken the Chrono Rift at the **Kasbah of the Udayas**.
2. **Era 1 — Before the Corsairs (1196–1270 CE, Almohad & Marinid Roots):**
   - **Bab El Mrissa (Marinid Sea Gate):** Trace the ancient silted-up naval canal leading into Salé's fortified shipyard.
   - **Great Mosque of Salé (*Al-Masjid Al-A'zam*):** Traverse medina rooftops to uncover pre-corsair chronicles.
3. **Era 2 — The Republic of Salé (1627–1668 CE, Corsair Golden Age):**
   - **Borj Adoumoue (Skala of Salé):** Scale Salé's Atlantic bastion and spot the secret approach across the river mouth.
   - **The Bou Regreg Sandbar (*La Barre*):** Chart the shallow corsair channel that kept deep-hulled European galleons out.
   - **Hassan Tower:** High-point synchronization overlooking the Bou Regreg valley.
4. **Era 3 — After the Corsairs & Final Level (1765 CE — Diplomacy & Maâmora Springs):**
   - **Historic Salé Medina (Legacy of Pasha Tahar Fennich):** Uncover the diplomatic charter and the eastern stone aqueduct trail.
   - **Ancient Aqueduct of Salé:** Follow the glowing water-line eastward out of Salé.
   - **Final Level — Maâmora Forest Water Sources:** Navigate the historic cork-oak forest, restore the hidden freshwater springs & relic, and reopen the portal back to 2026.

## Quick Start (2 Steps)

### 1. Connect Google Photorealistic 3D Tiles (Pick Either Option)
- **Option A — Cesium ion (Recommended, Free Account):**
  1. Sign up free at [ion.cesium.com](https://ion.cesium.com/) (Google Photorealistic 3D Tiles asset `2275207` is built in).
  2. Copy your Default Access Token from `ion.cesium.com/tokens` and run:
     ```powershell
     .\Scripts\set_tiles_key.ps1 -CesiumIonToken "YOUR_TOKEN" -RebuildLevel
     ```
  *(Or simply open the project in UE 5.8 and click **Connect to Cesium ion** in the Cesium panel!)*

- **Option B — Direct Google Maps Platform API Key:**
  1. Enable the **Map Tiles API** in Google Cloud Console.
  2. Run:
     ```powershell
     .\Scripts\set_tiles_key.ps1 -GoogleMapsApiKey "YOUR_GOOGLE_KEY" -RebuildLevel
     ```

### 2. Launch in Unreal Engine 5.8
```powershell
.\Scripts\build_and_launch.ps1 -LaunchOnly
```
Hit **Play (Alt+P)** to spawn at the **Kasbah of the Udayas Chrono-Rift Launch Pad** with parkour/platforming movement (`WASD`, `Space` double-jump/wall-jump, `Shift`/dash) looking across the **Bou Regreg** toward **Salé**, **Borj Adoumoue**, **Bab El Mrissa**, and the glowing trail east to **Maâmora Forest**.

## In-Editor Historical Navigation Tools
Open Unreal Editor's **Output Log**, switch the bottom input bar to **Python**, and run:
```python
import sys; sys.path.append(r"c:\Users\nadaf\Desktop\Pitched_Roof_and_Furniture\prototypes\sale-chronicles\Scripts")
import era_tools
era_tools.list_landmarks()
era_tools.teleport_to("bab_el_mrissa")
era_tools.teleport_to("maamoura")
era_tools.switch_era(2)  # 0=Present, 1=Pre-Corsair, 2=Corsair Golden Age, 3=Maâmora Finale
```

## Project Layout
- `SaleChronicles.uproject` — UE 5.8 project with `CesiumForUnreal`, `SunPosition`, `PythonScriptPlugin`, and ThirdPerson + Platforming parkour Blueprints.
- `Plugins/CesiumForUnreal/` — Official prebuilt Cesium for Unreal for UE 5.8.
- `Data/sale_chronicles_world.json` — Real GPS coordinates, eras, challenges, and historical codex entries.
- `Data/tiles_config.json` — Cesium ion / Google Maps 3D Tiles credentials (gitignored / local).
- `Scripts/build_sale_world.py` — Reproducible headless UE 5.8 Python level generator.
- `Scripts/era_tools.py` — Live Editor teleport & era-lighting switcher.
