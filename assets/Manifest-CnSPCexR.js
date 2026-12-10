var e=`// Eden Studio build manifest ("eden-build" format, version 1).
// Mirrors packages/core/src/build.ts. Plain public fields only, so both Unity's JsonUtility and
// System.Text.Json (used by the headless tests) can read it. Pure C#: no UnityEngine types.
using System;
using System.Collections.Generic;

namespace EdenStudio.Core
{
    [Serializable]
    public class BuildPoint
    {
        public double x;
        public double y;
        public double z;
    }

    [Serializable]
    public class BuildProp
    {
        public string key = "";
        public string type = "null";
        public double num;
        public string str = "";
        public bool @bool;
        public List<string> list = new List<string>();
    }

    [Serializable]
    public class BuildMesh
    {
        public string id = "";
        public string name = "";
        public string kind = "";
        public string categoryId = "";
        public string color = "#888888";
        public double height;
        public bool collider;
        public bool walkable;
        public List<double> vertices = new List<double>();
        public List<int> triangles = new List<int>();
        public string hash = "";
    }

    [Serializable]
    public class BuildEntity
    {
        public string id = "";
        public string typeId = "";
        public string templateId = "";
        public string name = "";
        public string team = "";
        public BuildPoint position = new BuildPoint();
        public double yaw;
        public double scale = 1;
        public double radius = 1;
        public bool blocking;
        public bool runtimeSupported;
        public List<BuildProp> props = new List<BuildProp>();
        public string hash = "";
    }

    [Serializable]
    public class BuildPath
    {
        public string id = "";
        public string name = "";
        public string team = "";
        public string kind = "";
        public bool loop;
        public List<BuildPoint> points = new List<BuildPoint>();
        public string hash = "";
    }

    [Serializable]
    public class BuildRing
    {
        public List<BuildPoint> points = new List<BuildPoint>();
    }

    [Serializable]
    public class BuildZone
    {
        public string id = "";
        public string name = "";
        public string zoneType = "";
        public bool runtimeSupported;
        public List<BuildRing> outlines = new List<BuildRing>();
        public List<double> vertices = new List<double>();
        public List<int> triangles = new List<int>();
        public BuildPoint center = new BuildPoint();
        public List<BuildProp> props = new List<BuildProp>();
        public string hash = "";
    }

    [Serializable]
    public class BuildCondition
    {
        public string type = "";
        public string label = "";
        public bool negate;
        public List<BuildProp> props = new List<BuildProp>();
    }

    [Serializable]
    public class BuildAction
    {
        public string type = "";
        public List<BuildProp> props = new List<BuildProp>();
    }

    [Serializable]
    public class BuildRule
    {
        public string id = "";
        public string name = "";
        public string scopeLevel = "project";
        public string scopeId = "";
        public string scopeTemplateId = "";
        public string triggerType = "";
        public List<BuildProp> triggerProps = new List<BuildProp>();
        public string conditionMode = "all";
        public List<BuildCondition> conditions = new List<BuildCondition>();
        public List<BuildAction> actions = new List<BuildAction>();
        public List<string> overriddenBy = new List<string>();
        public bool supported;
        public string unsupportedReason = "";
    }

    [Serializable]
    public class BuildPlayer
    {
        public string movement = "click-to-move";
        public string moveButton = "right";
        public string cameraStyle = "top-down";
        public double cameraPitch = 56;
        public double cameraYaw;
        public double cameraDistance = 22;
        public double cameraFov = 45;
        public bool cameraFollow = true;
        public bool cameraEdgePan;
        public double zoomMin = 10;
        public double zoomMax = 40;
        public double height = 1.8;
        public double radius = 0.5;
        public double moveSpeed = 5;
        public double maxHp = 600;
        public double damage = 40;
        public double attackRange = 2;
        public double attackSpeed = 1;
        public double respawnTime = 8;
    }

    [Serializable]
    public class BuildVisual
    {
        public string name = "";
        public string style = "realistic";
        public bool styleSupported = true;
        public string ground = "#6f9a52";
        public string wall = "#3b3b3b";
        public string water = "#4a90d9";
        public string accent = "#e8b04a";
        public string decor = "#c9a7e8";
        public bool outlineEnabled;
        public double outlineWidth = 0.04;
        public string outlineColor = "#111111";
        public double toonSteps = 3;
        public double sunPitch = 50;
        public double sunYaw = 30;
        public double sunIntensity = 1;
        public string sunColor = "#ffffff";
        public string ambientColor = "#9fb4c8";
        public double ambientIntensity = 0.6;
        public bool shadowsEnabled = true;
        public double shadowStrength = 0.6;
        public bool fogEnabled;
        public string fogColor = "#cfd8e3";
        public double fogDensity = 0.01;
        public double saturation = 1;
        // painterly style
        public double bandSoftness = 0.25;
        public string shadowTint = "#7b84c9";
        public double rimStrength = 0.35;
        public string rimColor = "#fff6e0";
        public double brushStrength = 0.22;
        public double brushScale = 2.5;
        public string skyTop = "#4f9be6";
        public string skyHorizon = "#fbe9c8";
    }

    [Serializable]
    public class BuildTeam
    {
        public string id = "";
        public string name = "";
        public string color = "#888888";
    }

    [Serializable]
    public class BuildNamed
    {
        public string id = "";
        public string name = "";
    }

    [Serializable]
    public class BuildItem
    {
        public string id = "";
        public string name = "";
        public string rarity = "";
        public double price;
        /// <summary>Equipment slot ("" = not equipment). One item per slot; buying another replaces it.</summary>
        public string slot = "";
        /// <summary>Tier within its slot (0 = no tier).</summary>
        public double tier;
        public double requiredLevel;
        public List<BuildItemStat> stats = new List<BuildItemStat>();
        /// <summary>Consumable: HP healed over healDuration seconds when used (0 = not consumable).</summary>
        public double heal;
        public double healDuration;
        /// <summary>"" or lifesteal | gold-bonus | low-hp-shield | vision-bonus.</summary>
        public string passive = "";
        public double passiveAmount;
        public double passiveThreshold = 30;
        public double passiveCooldown = 60;
    }

    [Serializable]
    public class BuildItemStat
    {
        public string key = "";
        public double value;
    }

    [Serializable]
    public class BuildLootEntry
    {
        public string kind = "";
        public string refId = "";
        public double chance;
        public double min;
        public double max;
    }

    [Serializable]
    public class BuildLootTable
    {
        public string id = "";
        public string name = "";
        public string ownership = "";
        public List<BuildLootEntry> entries = new List<BuildLootEntry>();
    }

    [Serializable]
    public class BuildBuff
    {
        public string id = "";
        public string name = "";
        public string stat = "";
        public double amount;
        public string mode = "percent";
        /// <summary>Seconds; 0 = until the match ends.</summary>
        public double duration;
        public string kind = "buff";
        /// <summary>refresh (default) or add (stacks; percentages add up).</summary>
        public string stacking = "refresh";
    }

    /// <summary>Match-wide team-game settings (mirrors MatchConfig). Defaults keep older manifests behaving as before.</summary>
    [Serializable]
    public class BuildMatch
    {
        public double teamSize = 1;
        public double startingGold;
        public double killCreditWindow = 10;
        public double heroKillGold;
        public double heroKillGoldPercent;
        public double awayFromBaseSpeedPercent;
        public double awayFromBaseArc = 178;
        public bool visionEnabled;
        public double unitVisionRadius = 12;
        public double xpPerLevel;
        public double maxLevel = 20;
        public double respawnAtLevel1 = 5;
        public double respawnAtMaxLevel;
        /// <summary>Shop rule: tier X needs every gear slot at tier X-1 or higher.</summary>
        public bool tierRequiresFullSet;
        /// <summary>"all-owned" (every tier, testing) or "loadout" (only up to the tiers the character owns).</summary>
        public string shopGearLimit = "all-owned";
        /// <summary>Highest owned tier per gear slot (key = slot, value = tier).</summary>
        public List<BuildItemStat> loadoutTiers = new List<BuildItemStat>();
        public string loadoutStartingItemId = "";
    }

    [Serializable]
    public class BuildManifest
    {
        public string format = "";
        public int formatVersion;
        public string generator = "";
        public string projectId = "";
        public string projectName = "";
        public int projectRevision;
        public string mapId = "";
        public string mapName = "";
        public string generatedAt = "";
        public string contentHash = "";
        public double mapWidth;
        public double mapHeight;
        public string coordinateNote = "";
        public List<BuildMesh> meshes = new List<BuildMesh>();
        public List<BuildEntity> entities = new List<BuildEntity>();
        public List<BuildPath> paths = new List<BuildPath>();
        public List<BuildZone> zones = new List<BuildZone>();
        public List<BuildRule> rules = new List<BuildRule>();
        public BuildPlayer player = new BuildPlayer();
        public BuildMatch match = new BuildMatch();
        public BuildVisual visual = new BuildVisual();
        public List<BuildTeam> teams = new List<BuildTeam>();
        public List<BuildNamed> currencies = new List<BuildNamed>();
        public List<BuildItem> items = new List<BuildItem>();
        public List<BuildLootTable> lootTables = new List<BuildLootTable>();
        public List<BuildBuff> buffs = new List<BuildBuff>();
        public double agentRadius = 0.5;
        public double agentHeight = 1.8;
        public double walkableArea;
        /// <summary>Walkable ground shrunk by the agent radius: closed rings in engine space, even-odd fill.</summary>
        public List<BuildRing> navigable = new List<BuildRing>();
        public List<string> warnings = new List<string>();

        public const string Format = "eden-build";
        public const int SupportedVersion = 1;

        /// <summary>Throws when the manifest is not a supported Eden build manifest.</summary>
        public void Validate()
        {
            if (format != Format) throw new FormatException("This file is not an Eden Studio build manifest.");
            if (formatVersion > SupportedVersion)
                throw new FormatException("This manifest was made by a newer Eden Studio (format " + formatVersion + "). Update the Eden Studio Bridge package.");
            if (mapWidth <= 0 || mapHeight <= 0) throw new FormatException("The manifest has no map size.");
        }

        public BuildEntity Entity(string id)
        {
            foreach (var e in entities) if (e.id == id) return e;
            return null;
        }
    }

    /// <summary>2D point in map space: meters, x right, y down (blueprint coordinates).</summary>
    public struct Vec2
    {
        public double x;
        public double y;

        public Vec2(double x, double y)
        {
            this.x = x;
            this.y = y;
        }

        public static double Distance(Vec2 a, Vec2 b)
        {
            double dx = a.x - b.x, dy = a.y - b.y;
            return Math.Sqrt(dx * dx + dy * dy);
        }

        public override string ToString()
        {
            return "(" + x.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + ", " + y.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + ")";
        }
    }

    public static class Coords
    {
        /// <summary>Engine point (x, z) to map point: (x, mapHeight - z).</summary>
        public static Vec2 FromEngine(BuildPoint p, double mapHeight)
        {
            return new Vec2(p.x, mapHeight - p.z);
        }

        public static Vec2 FromEngine(double x, double z, double mapHeight)
        {
            return new Vec2(x, mapHeight - z);
        }

        /// <summary>Map point to engine (x, z).</summary>
        public static void ToEngine(Vec2 p, double mapHeight, out double x, out double z)
        {
            x = p.x;
            z = mapHeight - p.y;
        }
    }

    public static class Props
    {
        public static BuildProp Find(List<BuildProp> props, string key)
        {
            if (props == null) return null;
            foreach (var p in props) if (p.key == key) return p;
            return null;
        }

        public static double Num(List<BuildProp> props, string key, double fallback)
        {
            var p = Find(props, key);
            return p != null && p.type == "number" && !double.IsNaN(p.num) && !double.IsInfinity(p.num) ? p.num : fallback;
        }

        public static string Str(List<BuildProp> props, string key, string fallback)
        {
            var p = Find(props, key);
            return p != null && p.type == "string" ? p.str : fallback;
        }

        public static bool Bool(List<BuildProp> props, string key, bool fallback)
        {
            var p = Find(props, key);
            return p != null && p.type == "bool" ? p.@bool : fallback;
        }

        public static List<string> List(List<BuildProp> props, string key)
        {
            var p = Find(props, key);
            return p != null && p.type == "list" ? p.list : new List<string>();
        }
    }
}
`;export{e as default};
//# sourceMappingURL=Manifest-CnSPCexR.js.map