var e=`{
 "format": "eden-build",
 "formatVersion": 1,
 "generator": "Eden Studio 0.1.0",
 "projectId": "arena_lane-test",
 "projectName": "Lane test",
 "projectRevision": 0,
 "mapId": "map_7qtg3elk02",
 "mapName": "Lane test",
 "generatedAt": "2026-01-01T00:00:00.000Z",
 "contentHash": "99545218",
 "mapWidth": 80,
 "mapHeight": 80,
 "coordinateNote": "Meters, Y up. Map (x, y) -> engine (x, 0, mapHeight - y). Yaw: degrees clockwise from +Z.",
 "meshes": [
  {
   "id": "ground",
   "name": "Ground",
   "kind": "ground",
   "categoryId": "ground",
   "color": "#7fae5b",
   "height": 0,
   "collider": true,
   "walkable": true,
   "vertices": [
    80,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    80,
    80,
    0,
    80
   ],
   "triangles": [
    2,
    3,
    0,
    2,
    0,
    1
   ],
   "hash": "2b0657e9"
  }
 ],
 "entities": [
  {
   "id": "ent_32xonixk0d",
   "typeId": "player-spawn",
   "templateId": "",
   "name": "Player spawn 1",
   "team": "blue",
   "position": {
    "x": 10,
    "y": 0,
    "z": 50
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1.5,
   "blocking": false,
   "runtimeSupported": true,
   "props": [],
   "hash": "66030ce4"
  },
  {
   "id": "ent_rup0zi9g0e",
   "typeId": "minion-spawner",
   "templateId": "",
   "name": "Minion spawn 1",
   "team": "blue",
   "position": {
    "x": 6,
    "y": 0,
    "z": 40
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1.5,
   "blocking": false,
   "runtimeSupported": true,
   "props": [
    {
     "key": "assistGold",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropLifetime",
     "type": "number",
     "num": 60,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropLockTime",
     "type": "number",
     "num": 20,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropOwner",
     "type": "string",
     "num": 0,
     "str": "opposite-team",
     "bool": false,
     "list": []
    },
    {
     "key": "dropPickupRange",
     "type": "number",
     "num": 2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropShareFraction",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropShareRange",
     "type": "number",
     "num": 10,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "firstWaveTime",
     "type": "number",
     "num": 2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "goldReward",
     "type": "number",
     "num": 15,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionAggroRange",
     "type": "number",
     "num": 6,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionAttackRange",
     "type": "number",
     "num": 1.8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionDamage",
     "type": "number",
     "num": 12,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionHp",
     "type": "number",
     "num": 300,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionSpeed",
     "type": "number",
     "num": 3.2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionsPerWave",
     "type": "number",
     "num": 3,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "pathId",
     "type": "string",
     "num": 0,
     "str": "pth_fixsrax00b",
     "bool": false,
     "list": []
    },
    {
     "key": "rewardDelivery",
     "type": "string",
     "num": 0,
     "str": "direct",
     "bool": false,
     "list": []
    },
    {
     "key": "waveInterval",
     "type": "number",
     "num": 20,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 20,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "b381571f"
  },
  {
   "id": "ent_velk769k0f",
   "typeId": "minion-spawner",
   "templateId": "",
   "name": "Minion spawn 2",
   "team": "red",
   "position": {
    "x": 74,
    "y": 0,
    "z": 40
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1.5,
   "blocking": false,
   "runtimeSupported": true,
   "props": [
    {
     "key": "assistGold",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropLifetime",
     "type": "number",
     "num": 60,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropLockTime",
     "type": "number",
     "num": 20,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropOwner",
     "type": "string",
     "num": 0,
     "str": "opposite-team",
     "bool": false,
     "list": []
    },
    {
     "key": "dropPickupRange",
     "type": "number",
     "num": 2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropShareFraction",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "dropShareRange",
     "type": "number",
     "num": 10,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "firstWaveTime",
     "type": "number",
     "num": 2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "goldReward",
     "type": "number",
     "num": 15,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionAggroRange",
     "type": "number",
     "num": 6,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionAttackRange",
     "type": "number",
     "num": 1.8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionDamage",
     "type": "number",
     "num": 12,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionHp",
     "type": "number",
     "num": 300,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionSpeed",
     "type": "number",
     "num": 3.2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "minionsPerWave",
     "type": "number",
     "num": 3,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "pathId",
     "type": "string",
     "num": 0,
     "str": "pth_zudszi9o0c",
     "bool": false,
     "list": []
    },
    {
     "key": "rewardDelivery",
     "type": "string",
     "num": 0,
     "str": "direct",
     "bool": false,
     "list": []
    },
    {
     "key": "waveInterval",
     "type": "number",
     "num": 20,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 20,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "5a1e6225"
  },
  {
   "id": "ent_jmp0nu5o0g",
   "typeId": "turret",
   "templateId": "",
   "name": "Turret 1",
   "team": "blue",
   "position": {
    "x": 22,
    "y": 0,
    "z": 44
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1.5,
   "blocking": true,
   "runtimeSupported": true,
   "props": [
    {
     "key": "armor",
     "type": "number",
     "num": 30,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackRange",
     "type": "number",
     "num": 8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackSpeed",
     "type": "number",
     "num": 0.8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "damage",
     "type": "number",
     "num": 90,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "goldReward",
     "type": "number",
     "num": 250,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "maxHp",
     "type": "number",
     "num": 2500,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "targetPriority",
     "type": "string",
     "num": 0,
     "str": "minions-first",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 150,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "fcf0549e"
  },
  {
   "id": "ent_ju10vu140h",
   "typeId": "turret",
   "templateId": "",
   "name": "Turret 2",
   "team": "red",
   "position": {
    "x": 58,
    "y": 0,
    "z": 36
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1.5,
   "blocking": true,
   "runtimeSupported": true,
   "props": [
    {
     "key": "armor",
     "type": "number",
     "num": 30,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackRange",
     "type": "number",
     "num": 8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackSpeed",
     "type": "number",
     "num": 0.8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "damage",
     "type": "number",
     "num": 90,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "goldReward",
     "type": "number",
     "num": 250,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "maxHp",
     "type": "number",
     "num": 2500,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "targetPriority",
     "type": "string",
     "num": 0,
     "str": "minions-first",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 150,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "fde5691d"
  },
  {
   "id": "ent_32p07y1w0i",
   "typeId": "structure",
   "templateId": "",
   "name": "Structure 1",
   "team": "blue",
   "position": {
    "x": 3,
    "y": 0,
    "z": 34
   },
   "yaw": 0,
   "scale": 1,
   "radius": 3,
   "blocking": true,
   "runtimeSupported": true,
   "props": [
    {
     "key": "armor",
     "type": "number",
     "num": 50,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "destructible",
     "type": "bool",
     "num": 0,
     "str": "",
     "bool": true,
     "list": []
    },
    {
     "key": "footprint",
     "type": "number",
     "num": 3,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "goldReward",
     "type": "number",
     "num": 500,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "maxHp",
     "type": "number",
     "num": 5000,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 300,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "8d3c7c4e"
  },
  {
   "id": "ent_3etwbml00j",
   "typeId": "structure",
   "templateId": "",
   "name": "Structure 2",
   "team": "red",
   "position": {
    "x": 77,
    "y": 0,
    "z": 46
   },
   "yaw": 0,
   "scale": 1,
   "radius": 3,
   "blocking": true,
   "runtimeSupported": true,
   "props": [
    {
     "key": "armor",
     "type": "number",
     "num": 50,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "destructible",
     "type": "bool",
     "num": 0,
     "str": "",
     "bool": true,
     "list": []
    },
    {
     "key": "footprint",
     "type": "number",
     "num": 3,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "goldReward",
     "type": "number",
     "num": 500,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "maxHp",
     "type": "number",
     "num": 5000,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 300,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "09204bfa"
  }
 ],
 "paths": [
  {
   "id": "pth_fixsrax00b",
   "name": "Lane (blue)",
   "team": "blue",
   "kind": "lane",
   "loop": false,
   "points": [
    {
     "x": 8,
     "y": 0,
     "z": 40
    },
    {
     "x": 40,
     "y": 0,
     "z": 44
    },
    {
     "x": 72,
     "y": 0,
     "z": 40
    }
   ],
   "hash": "41e10f1d"
  },
  {
   "id": "pth_zudszi9o0c",
   "name": "Lane (red)",
   "team": "red",
   "kind": "lane",
   "loop": false,
   "points": [
    {
     "x": 72,
     "y": 0,
     "z": 40
    },
    {
     "x": 40,
     "y": 0,
     "z": 36
    },
    {
     "x": 8,
     "y": 0,
     "z": 40
    }
   ],
   "hash": "009f3d41"
  }
 ],
 "zones": [],
 "rules": [],
 "player": {
  "movement": "click-to-move",
  "moveButton": "right",
  "cameraStyle": "top-down",
  "cameraPitch": 56,
  "cameraYaw": 0,
  "cameraDistance": 22,
  "cameraFov": 40,
  "cameraFollow": true,
  "cameraEdgePan": false,
  "zoomMin": 12,
  "zoomMax": 34,
  "height": 1.8,
  "radius": 0.45,
  "moveSpeed": 5,
  "maxHp": 600,
  "damage": 45,
  "attackRange": 2.2,
  "attackSpeed": 1,
  "respawnTime": 8
 },
 "match": {
  "teamSize": 1,
  "startingGold": 0,
  "killCreditWindow": 10,
  "heroKillGold": 0,
  "heroKillGoldPercent": 0,
  "awayFromBaseSpeedPercent": 0,
  "awayFromBaseArc": 178,
  "visionEnabled": false,
  "unitVisionRadius": 12,
  "xpPerLevel": 0,
  "maxLevel": 20,
  "respawnAtLevel1": 5,
  "respawnAtMaxLevel": 0,
  "tierRequiresFullSet": false,
  "shopGearLimit": "all-owned",
  "loadoutTiers": [],
  "loadoutStartingItemId": ""
 },
 "visual": {
  "name": "Default look",
  "style": "realistic",
  "styleSupported": true,
  "ground": "#7fae5b",
  "wall": "#6b6257",
  "water": "#3f7fc4",
  "accent": "#e8b13a",
  "decor": "#b69ad6",
  "outlineEnabled": false,
  "outlineWidth": 0.02,
  "outlineColor": "#1b1b1b",
  "toonSteps": 3,
  "sunPitch": 50,
  "sunYaw": 35,
  "sunIntensity": 1.1,
  "sunColor": "#fff4e0",
  "ambientColor": "#8fa3bf",
  "ambientIntensity": 1,
  "shadowsEnabled": true,
  "shadowStrength": 0.8,
  "fogEnabled": false,
  "fogColor": "#c8d4e0",
  "fogDensity": 0.004,
  "saturation": 1,
  "bandSoftness": 0.25,
  "shadowTint": "#7b84c9",
  "rimStrength": 0.35,
  "rimColor": "#fff6e0",
  "brushStrength": 0.22,
  "brushScale": 2.5,
  "skyTop": "#4f9be6",
  "skyHorizon": "#fbe9c8"
 },
 "teams": [
  {
   "id": "blue",
   "name": "Blue",
   "color": "#3b82f6"
  },
  {
   "id": "red",
   "name": "Red",
   "color": "#ef4444"
  }
 ],
 "currencies": [
  {
   "id": "gold",
   "name": "Gold"
  }
 ],
 "items": [],
 "lootTables": [],
 "buffs": [],
 "agentRadius": 0.45,
 "agentHeight": 1.8,
 "walkableArea": 6400,
 "navigable": [
  {
   "points": [
    {
     "x": 79.55,
     "y": 0,
     "z": 0.45
    },
    {
     "x": 0.45,
     "y": 0,
     "z": 0.45
    },
    {
     "x": 0.45,
     "y": 0,
     "z": 79.55
    },
    {
     "x": 79.55,
     "y": 0,
     "z": 79.55
    }
   ]
  }
 ],
 "warnings": []
}
`;export{e as default};
//# sourceMappingURL=minions-lane.eden-build-DFv_f3cv.js.map