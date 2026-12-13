# 3D models

Models that MF-JSON files can use as a MovingPoint `base`, for example:

```json
"base": { "type": "glTF", "href": "models/ToyCar-no-fabric.glb" }
```

A relative `href` is resolved against the page, so it works wherever the
app is served.

## ToyCar-no-fabric.glb

The Khronos glTF sample model
[Toy Car](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar)
(toy car model created by Guido Odendahl, materials edited by Eric
Chadwick), licensed
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/legalcode).

Changed for STINUUM: the cloth the toy stands on (node `Fabric`) and the
authoring cameras are removed, and the model is packed into one binary
glTF file with its textures. The car body and glass are unchanged.
