# EV ARCA Charge

A Waze-style map of EV charging stations in the Philippines. It works on phones, and you can install it to your home screen as an app (PWA).

- 765 public charging stations, tagged **Free**, **Paid** or **Price unconfirmed**, with the rate per kWh where one is listed
- Filters for Free/Paid, DC fast charging and connector type (Type 2, CCS2, GB/T, CHAdeMO), plus ★ pinned stations
- A route planner with charging stops: it suggests chargers within 3 km of your road
- Turn-by-turn navigation inside the app: the map follows your GPS position, a next-turn banner shows the distance, voice prompts read each turn, the screen stays awake, and the app reroutes when you leave the route. Charging stops are waypoints, and **Preview drive** simulates the trip

## Data sources

Station data comes from the DOE EVCS Locator (June 2026 listing), Open Charge Map, the Voltai locator and community listings, as compiled by Expressway.ph. Each station links to its own source. On top of that, a few operator announcements are applied:

- SM Supermalls: free for up to 3 hours
- ACMobility: new rates from Oct 16, 2026
- V-Green: free for VinFast owners until Mar 31, 2029

Prices change often, so check the operator's app before you go.

## Services used

- Map: OpenFreeMap vector tiles (free, no key), data © OpenStreetMap contributors; falls back to openstreetmap.org raster tiles
- Road routing and turn instructions: the OSRM public demo server (free, fine for testing and light use; switch to a hosted routing service such as a self-hosted OSRM, GraphHopper or Mapbox before many people use it)
- Place search: Nominatim (OpenStreetMap)
- Map library: MapLibre GL JS 5.24.1 (rotate with two fingers, compass for N/E/S/W, heading-up while driving)
- Philippines outline: Natural Earth

`tools/build.py` rebuilds `stations.json` from the raw data export.

## Deploy

- **GitHub Pages:** https://rhoneltapia08-hub.github.io/ev-charging-ph/
- **Render (free static site):** [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/rhoneltapia08-hub/ev-charging-ph). It uses `render.yaml`.
