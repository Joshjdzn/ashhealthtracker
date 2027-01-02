# World outline for the map

`world-110m.json` is what Ash HQ's map draws (Travel → Map, and a trip's Maps tab). It's built once, offline, from:

- **Natural Earth** 1:110m Admin 0 countries: public domain (naturalearthdata.com).
- **world-atlas** 2.0.2 by Mike Bostock, which packages it as TopoJSON: ISC licence (`LICENSE-world-atlas.txt`).

Format: `{ v, scale, source, countries: [{ id, n, r }] }`. `id` is the ISO 3166-1 numeric code, `n` the name as Natural
Earth writes it, `r` the rings as flat `[lng, lat, lng, lat, …]` lists in tenths of a degree. Antarctica is left out.
Very small countries (Singapore, Malta, Andorra, Monaco and the like) have no outline at this scale: the map still counts
them if your places or trips name them, and says they aren't drawn.

No map tiles, no map service and no location: the outline is served by Ash HQ itself, after sign-in, and cached for a week.

## Rebuilding

```
npm install --no-save world-atlas@2.0.2 topojson-client@3.1.0   # in a scratch folder, not this repository
node build-map.mjs /path/to/vendor/map/world-110m.json
```

`build-map.mjs`: `topojson.feature(topo, topo.objects.countries)`, skip Antarctica, round each point to 0.1°, drop
repeated points and rings with fewer than four points, keep `{ id, n: properties.name, r }`, sort by name.
