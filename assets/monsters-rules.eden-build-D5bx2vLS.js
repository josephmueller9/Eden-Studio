var e=`{
 "format": "eden-build",
 "formatVersion": 1,
 "generator": "Eden Studio 0.1.0",
 "projectId": "arena_monster-test",
 "projectName": "Monster test",
 "projectRevision": 0,
 "mapId": "map_l0ve1gze02",
 "mapName": "Monster test",
 "generatedAt": "2026-01-01T00:00:00.000Z",
 "contentHash": "f8d0b6ce",
 "mapWidth": 50,
 "mapHeight": 50,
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
    50,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    50,
    50,
    0,
    50
   ],
   "triangles": [
    2,
    3,
    0,
    2,
    0,
    1
   ],
   "hash": "37109e9d"
  }
 ],
 "entities": [
  {
   "id": "ent_dgjat07i0b",
   "typeId": "player-spawn",
   "templateId": "",
   "name": "Player spawn 1",
   "team": "blue",
   "position": {
    "x": 8,
    "y": 0,
    "z": 25
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1.5,
   "blocking": false,
   "runtimeSupported": true,
   "props": [],
   "hash": "1f908c99"
  },
  {
   "id": "ent_90rqt87a0c",
   "typeId": "monster",
   "templateId": "",
   "name": "Monster 1",
   "team": "",
   "position": {
    "x": 32,
    "y": 0,
    "z": 25
   },
   "yaw": 0,
   "scale": 1,
   "radius": 1,
   "blocking": false,
   "runtimeSupported": true,
   "props": [
    {
     "key": "aggression",
     "type": "string",
     "num": 0,
     "str": "aggressive",
     "bool": false,
     "list": []
    },
    {
     "key": "aggroRange",
     "type": "number",
     "num": 7,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "arenaDamagePerSecond",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "arenaRadius",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "arenaSlowPercent",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "armor",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "assistGold",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackRange",
     "type": "number",
     "num": 2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackSpeed",
     "type": "number",
     "num": 1,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "damage",
     "type": "number",
     "num": 25,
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
     "str": "killer-team",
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
     "key": "goldReward",
     "type": "number",
     "num": 40,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "initialSpawnTime",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "leashRange",
     "type": "number",
     "num": 12,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "lootTableId",
     "type": "null",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "maxHp",
     "type": "number",
     "num": 400,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "moveSpeed",
     "type": "number",
     "num": 3.5,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "regenPercentPerSecond",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "resetOnLeash",
     "type": "bool",
     "num": 0,
     "str": "",
     "bool": true,
     "list": []
    },
    {
     "key": "respawnTime",
     "type": "number",
     "num": 10,
     "str": "",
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
     "key": "spawnCount",
     "type": "number",
     "num": 2,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "stationary",
     "type": "bool",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "targetPriority",
     "type": "string",
     "num": 0,
     "str": "closest",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 60,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "db7ce120"
  },
  {
   "id": "ent_dkru14fi0d",
   "typeId": "boss",
   "templateId": "",
   "name": "Boss 1",
   "team": "",
   "position": {
    "x": 42,
    "y": 0,
    "z": 40
   },
   "yaw": 0,
   "scale": 1,
   "radius": 2.5,
   "blocking": false,
   "runtimeSupported": true,
   "props": [
    {
     "key": "aggression",
     "type": "string",
     "num": 0,
     "str": "aggressive",
     "bool": false,
     "list": []
    },
    {
     "key": "aggroRange",
     "type": "number",
     "num": 8,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "arenaDamagePerSecond",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "arenaRadius",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "arenaSlowPercent",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "armor",
     "type": "number",
     "num": 40,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "assistGold",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackRange",
     "type": "number",
     "num": 3.5,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "attackSpeed",
     "type": "number",
     "num": 1,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "damage",
     "type": "number",
     "num": 120,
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
     "str": "killer-team",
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
     "key": "goldReward",
     "type": "number",
     "num": 300,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "initialSpawnTime",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "leashRange",
     "type": "number",
     "num": 16,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "lootTableId",
     "type": "null",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "maxHp",
     "type": "number",
     "num": 4000,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "moveSpeed",
     "type": "number",
     "num": 3,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "regenPercentPerSecond",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "resetOnLeash",
     "type": "bool",
     "num": 0,
     "str": "",
     "bool": true,
     "list": []
    },
    {
     "key": "respawnTime",
     "type": "number",
     "num": 300,
     "str": "",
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
     "key": "spawnCount",
     "type": "number",
     "num": 1,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "stationary",
     "type": "bool",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "targetPriority",
     "type": "string",
     "num": 0,
     "str": "closest",
     "bool": false,
     "list": []
    },
    {
     "key": "xpReward",
     "type": "number",
     "num": 600,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "hash": "161fadd9"
  }
 ],
 "paths": [],
 "zones": [],
 "rules": [
  {
   "id": "rul_scenario01",
   "name": "Announce kills",
   "scopeLevel": "project",
   "scopeId": "",
   "scopeTemplateId": "",
   "triggerType": "entity.died",
   "triggerProps": [
    {
     "key": "subjectType",
     "type": "string",
     "num": 0,
     "str": "monster",
     "bool": false,
     "list": []
    }
   ],
   "conditionMode": "all",
   "conditions": [],
   "actions": [
    {
     "type": "message.show",
     "props": [
      {
       "key": "text",
       "type": "string",
       "num": 0,
       "str": "A monster was defeated!",
       "bool": false,
       "list": []
      }
     ]
    }
   ],
   "overriddenBy": [],
   "supported": true,
   "unsupportedReason": ""
  },
  {
   "id": "rul_scenario02",
   "name": "Monster bounty",
   "scopeLevel": "project",
   "scopeId": "",
   "scopeTemplateId": "",
   "triggerType": "entity.died",
   "triggerProps": [
    {
     "key": "subjectType",
     "type": "string",
     "num": 0,
     "str": "monster",
     "bool": false,
     "list": []
    }
   ],
   "conditionMode": "all",
   "conditions": [
    {
     "type": "killer.isPlayer",
     "label": "the killer is a player",
     "negate": false,
     "props": []
    }
   ],
   "actions": [
    {
     "type": "currency.award",
     "props": [
      {
       "key": "amount",
       "type": "number",
       "num": 40,
       "str": "",
       "bool": false,
       "list": []
      },
      {
       "key": "currencyId",
       "type": "string",
       "num": 0,
       "str": "gold",
       "bool": false,
       "list": []
      },
      {
       "key": "recipient",
       "type": "string",
       "num": 0,
       "str": "killer",
       "bool": false,
       "list": []
      }
     ]
    },
    {
     "type": "xp.grant",
     "props": [
      {
       "key": "amount",
       "type": "number",
       "num": 60,
       "str": "",
       "bool": false,
       "list": []
      },
      {
       "key": "recipient",
       "type": "string",
       "num": 0,
       "str": "killer",
       "bool": false,
       "list": []
      }
     ]
    }
   ],
   "overriddenBy": [],
   "supported": true,
   "unsupportedReason": ""
  },
  {
   "id": "rul_scenario03",
   "name": "Wolf loot",
   "scopeLevel": "project",
   "scopeId": "",
   "scopeTemplateId": "",
   "triggerType": "entity.died",
   "triggerProps": [
    {
     "key": "subjectType",
     "type": "string",
     "num": 0,
     "str": "monster",
     "bool": false,
     "list": []
    }
   ],
   "conditionMode": "all",
   "conditions": [
    {
     "type": "killer.isPlayer",
     "label": "the killer is a player",
     "negate": false,
     "props": []
    },
    {
     "type": "random.chance",
     "label": "a random chance succeeds",
     "negate": false,
     "props": [
      {
       "key": "percent",
       "type": "number",
       "num": 70,
       "str": "",
       "bool": false,
       "list": []
      }
     ]
    }
   ],
   "actions": [
    {
     "type": "loot.roll",
     "props": [
      {
       "key": "lootTableId",
       "type": "string",
       "num": 0,
       "str": "loot_wolf",
       "bool": false,
       "list": []
      },
      {
       "key": "recipient",
       "type": "string",
       "num": 0,
       "str": "killer",
       "bool": false,
       "list": []
      }
     ]
    }
   ],
   "overriddenBy": [],
   "supported": true,
   "unsupportedReason": ""
  },
  {
   "id": "rul_scenario04",
   "name": "Haste on kill",
   "scopeLevel": "project",
   "scopeId": "",
   "scopeTemplateId": "",
   "triggerType": "entity.died",
   "triggerProps": [
    {
     "key": "subjectType",
     "type": "string",
     "num": 0,
     "str": "monster",
     "bool": false,
     "list": []
    }
   ],
   "conditionMode": "all",
   "conditions": [],
   "actions": [
    {
     "type": "buff.apply",
     "props": [
      {
       "key": "buffId",
       "type": "string",
       "num": 0,
       "str": "buff_haste",
       "bool": false,
       "list": []
      },
      {
       "key": "target",
       "type": "string",
       "num": 0,
       "str": "killer",
       "bool": false,
       "list": []
      }
     ]
    }
   ],
   "overriddenBy": [],
   "supported": true,
   "unsupportedReason": ""
  },
  {
   "id": "rul_scenario05",
   "name": "Ten seconds",
   "scopeLevel": "project",
   "scopeId": "",
   "scopeTemplateId": "",
   "triggerType": "match.time",
   "triggerProps": [
    {
     "key": "repeatEvery",
     "type": "number",
     "num": 0,
     "str": "",
     "bool": false,
     "list": []
    },
    {
     "key": "seconds",
     "type": "number",
     "num": 10,
     "str": "",
     "bool": false,
     "list": []
    }
   ],
   "conditionMode": "all",
   "conditions": [],
   "actions": [
    {
     "type": "message.show",
     "props": [
      {
       "key": "text",
       "type": "string",
       "num": 0,
       "str": "Ten seconds have passed.",
       "bool": false,
       "list": []
      }
     ]
    }
   ],
   "overriddenBy": [],
   "supported": true,
   "unsupportedReason": ""
  }
 ],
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
 "items": [
  {
   "id": "item_potion",
   "name": "Potion",
   "rarity": "common",
   "price": 10,
   "slot": "",
   "tier": 0,
   "requiredLevel": 0,
   "stats": [],
   "heal": 0,
   "healDuration": 0,
   "passive": "",
   "passiveAmount": 0,
   "passiveThreshold": 30,
   "passiveCooldown": 60
  }
 ],
 "lootTables": [
  {
   "id": "loot_wolf",
   "name": "Wolf loot",
   "ownership": "killer",
   "entries": [
    {
     "kind": "item",
     "refId": "item_potion",
     "chance": 0.6,
     "min": 1,
     "max": 1
    },
    {
     "kind": "currency",
     "refId": "gold",
     "chance": 1,
     "min": 5,
     "max": 15
    }
   ]
  }
 ],
 "buffs": [
  {
   "id": "buff_haste",
   "name": "Haste",
   "stat": "moveSpeed",
   "amount": 0.25,
   "mode": "percent",
   "duration": 6,
   "kind": "buff",
   "stacking": "refresh"
  }
 ],
 "agentRadius": 0.45,
 "agentHeight": 1.8,
 "walkableArea": 2500,
 "navigable": [
  {
   "points": [
    {
     "x": 49.55,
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
     "z": 49.55
    },
    {
     "x": 49.55,
     "y": 0,
     "z": 49.55
    }
   ]
  }
 ],
 "warnings": []
}
`;export{e as default};
//# sourceMappingURL=monsters-rules.eden-build-D5bx2vLS.js.map