// Eden runtime simulation: the gameplay of the generated prototype.
//
// A faithful C# port of packages/core/src/sim/simulation.ts (the browser playtest), so the Unity
// scene behaves like the browser playtest: click-to-move with pathfinding, monsters with aggro /
// leash / reset / respawn, minion waves along lanes, turrets, destructible structures, zones
// (safe, healing, restricted), interactions (NPC, chest, portal, vendor), rewards, loot and the
// supported world rules. Every decision is logged in plain language for rule debugging.
//
// Pure C#: Unity components drive Step() and render the units (Runtime/Unity/EdenGame.cs).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace EdenStudio.Core
{
    public sealed class Buff
    {
        public string buffId;
        public string stat;
        public double amount;
        public string mode;
        public double until;
    }

    public sealed class SimUnit
    {
        public string id;
        public string kind; // player | monster | boss | minion | turret | structure
        public string entityId;
        public string templateId;
        public string name;
        public string team;
        public Vec2 pos;
        public Vec2 home;
        public double radius;
        public double hp;
        public double maxHp;
        public double damage;
        public double armor;
        public double attackRange;
        public double attackSpeed;
        public double moveSpeed;
        public double aggroRange;
        public double leashRange;
        public string aggression;
        public string targetPriority;
        public bool resetOnLeash;
        public bool destructible;
        public double xpReward;
        public double goldReward;
        public string lootTableId;
        public bool alive = true;
        public string state = "idle"; // idle | moving | chasing | returning | lane | dead
        public string targetId;
        public List<Vec2> path = new List<Vec2>();
        public double pathAge;
        public double attackCooldown;
        public string lastAttackerId;
        public List<Vec2> lanePoints = new List<Vec2>();
        public int laneIndex;
        public List<Buff> buffs = new List<Buff>();
        public double gold;
        public double xp;
        public List<string> inventory = new List<string>();
        public Dictionary<string, double> currencies = new Dictionary<string, double>();
        public List<string> zones = new List<string>();
        public string spawnerId;

        public double Currency(string id)
        {
            double v;
            return currencies.TryGetValue(id, out v) ? v : 0;
        }
    }

    public sealed class SimEvent
    {
        public double t;
        public string kind;
        public string text;
        public string subjectId;
        public string otherId;
        public string ruleId;

        public override string ToString()
        {
            return t.ToString("0.0", CultureInfo.InvariantCulture) + "s " + text;
        }
    }

    public sealed class SimMessage
    {
        public double t;
        public string text;
    }

    public sealed class MatchResult
    {
        public string winner;
        public double t;
    }

    public sealed class Simulation
    {
        public readonly BuildManifest Manifest;
        public readonly INavigator Nav;
        public readonly List<SimUnit> Units = new List<SimUnit>();
        public readonly List<SimEvent> Log = new List<SimEvent>();
        public readonly List<SimMessage> Messages = new List<SimMessage>();
        public double Time;
        public MatchResult Ended;
        public string PlayerId;
        /// <summary>Raised for every logged event (the Unity HUD listens to this).</summary>
        public event Action<SimEvent> OnEvent;

        readonly Rng rng;
        readonly List<MonsterSpawner> monsterSpawners = new List<MonsterSpawner>();
        readonly List<MinionSpawner> minionSpawners = new List<MinionSpawner>();
        List<Respawn> respawnQueue = new List<Respawn>();
        readonly Dictionary<string, double> chestReadyAt = new Dictionary<string, double>();
        readonly List<ZoneTris> zoneTris = new List<ZoneTris>();
        readonly Dictionary<string, double> firedTimeRules = new Dictionary<string, double>();
        readonly HashSet<string> warnedRules = new HashSet<string>();
        readonly Dictionary<string, double> pendingRespawnOverride = new Dictionary<string, double>();
        int nextUnit = 1;

        sealed class MonsterSpawner
        {
            public BuildEntity entity;
            public List<KeyValuePair<double, int>> pending = new List<KeyValuePair<double, int>>(); // (at, index)
        }

        sealed class MinionSpawner
        {
            public BuildEntity entity;
            public double nextWave;
            public int waves;
        }

        sealed class Respawn
        {
            public double at;
            public string unitId;
        }

        sealed class ZoneTris
        {
            public BuildZone zone;
            public List<Vec2[]> tris = new List<Vec2[]>();
        }

        sealed class RuleContext
        {
            public SimUnit subject;
            public SimUnit killer;
            public SimUnit player;
            public BuildZone zone;
        }

        public Simulation(BuildManifest manifest, INavigator nav = null, int seed = 1, string playerTeam = null)
        {
            Manifest = manifest;
            Nav = nav ?? NavGrid.FromManifest(manifest, 0.5);
            rng = new Rng((uint)seed);
            foreach (var z in manifest.zones)
            {
                var zt = new ZoneTris { zone = z };
                for (int i = 0; i + 2 < z.triangles.Count; i += 3)
                {
                    var tri = new Vec2[3];
                    for (int k = 0; k < 3; k++)
                    {
                        int vi = z.triangles[i + k] * 3;
                        tri[k] = Coords.FromEngine(z.vertices[vi], z.vertices[vi + 2], manifest.mapHeight);
                    }
                    zt.tris.Add(tri);
                }
                zoneTris.Add(zt);
            }
            Setup(playerTeam);
        }

        // ------------------------------------------------------------------ setup

        Vec2 EntityPos(BuildEntity e)
        {
            return Coords.FromEngine(e.position, Manifest.mapHeight);
        }

        void Setup(string playerTeam)
        {
            var spawns = Manifest.entities.Where(e => e.typeId == "player-spawn").ToList();
            var spawn = (!string.IsNullOrEmpty(playerTeam) ? spawns.FirstOrDefault(s => s.team == playerTeam) : null) ?? spawns.FirstOrDefault();
            if (spawn != null)
            {
                var pl = Manifest.player;
                var u = MakeUnit("player", spawn);
                u.name = "Player";
                u.team = !string.IsNullOrEmpty(spawn.team) ? spawn.team : (!string.IsNullOrEmpty(playerTeam) ? playerTeam : "player");
                u.maxHp = pl.maxHp;
                u.hp = pl.maxHp;
                u.damage = pl.damage;
                u.attackRange = pl.attackRange;
                u.attackSpeed = pl.attackSpeed;
                u.moveSpeed = pl.moveSpeed;
                u.radius = pl.radius;
                PlayerId = u.id;
                AddUnit(u, "Player spawned");
            }
            foreach (var e in Manifest.entities)
            {
                if (e.typeId == "monster" || e.typeId == "boss")
                {
                    int count = Math.Max(1, (int)JsRound(Props.Num(e.props, "spawnCount", 1)));
                    double at = Props.Num(e.props, "initialSpawnTime", 0);
                    var s = new MonsterSpawner { entity = e };
                    for (int i = 0; i < count; i++) s.pending.Add(new KeyValuePair<double, int>(at, i));
                    monsterSpawners.Add(s);
                }
                else if (e.typeId == "minion-spawner")
                {
                    minionSpawners.Add(new MinionSpawner { entity = e, nextWave = Props.Num(e.props, "firstWaveTime", 5) });
                }
                else if (e.typeId == "turret" || e.typeId == "structure")
                {
                    AddUnit(MakeUnit(e.typeId, e), null);
                }
                else if (e.typeId == "treasure-chest")
                {
                    chestReadyAt[e.id] = 0;
                }
            }
            ProcessSpawners();
        }

        SimUnit MakeUnit(string kind, BuildEntity e)
        {
            var p = e.props;
            var pos = EntityPos(e);
            var u = new SimUnit
            {
                id = "u" + (nextUnit++).ToString(CultureInfo.InvariantCulture),
                kind = kind,
                entityId = e.id,
                templateId = e.templateId,
                name = e.name,
                team = e.team ?? "",
                pos = pos,
                home = pos,
                radius = kind == "structure" ? Props.Num(p, "footprint", e.radius) : kind == "turret" ? e.radius : 0.5,
                maxHp = Props.Num(p, "maxHp", 100),
                damage = Props.Num(p, "damage", 10),
                armor = Props.Num(p, "armor", 0),
                attackRange = Props.Num(p, "attackRange", 2),
                attackSpeed = Props.Num(p, "attackSpeed", 1),
                moveSpeed = kind == "turret" || kind == "structure" ? 0 : Props.Num(p, "moveSpeed", 3.5),
                aggroRange = Props.Num(p, "aggroRange", kind == "turret" ? Props.Num(p, "attackRange", 8) : 6),
                leashRange = Props.Num(p, "leashRange", 14),
                aggression = Props.Str(p, "aggression", "aggressive"),
                targetPriority = Props.Str(p, "targetPriority", "closest"),
                resetOnLeash = Props.Bool(p, "resetOnLeash", true),
                destructible = Props.Bool(p, "destructible", true),
                xpReward = Props.Num(p, "xpReward", 0),
                goldReward = Props.Num(p, "goldReward", 0),
                lootTableId = Props.Str(p, "lootTableId", ""),
                spawnerId = e.id,
            };
            if (kind == "structure") u.damage = 0;
            u.hp = u.maxHp;
            return u;
        }

        void AddUnit(SimUnit u, string text)
        {
            Units.Add(u);
            Emit("spawn", text ?? u.name + " spawned.", u.id);
            FireRules("entity.spawned", new RuleContext { subject = u });
        }

        // ------------------------------------------------------------------ public API

        public SimUnit Unit(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var u in Units) if (u.id == id) return u;
            return null;
        }

        public SimUnit Player { get { return Unit(PlayerId); } }

        /// <summary>Move the player. Returns null on success or a reason.</summary>
        public string Move(double x, double y)
        {
            var pl = Player;
            if (pl == null || !pl.alive || Ended != null) return "The player cannot act right now.";
            var path = Nav.FindPath(pl.pos, new Vec2(x, y));
            if (path == null)
            {
                Emit("path", "No walkable route to " + new Vec2(x, y) + ".", pl.id);
                return "No walkable route there.";
            }
            pl.path = path;
            pl.state = "moving";
            pl.targetId = null;
            return null;
        }

        public string Attack(string targetId)
        {
            var pl = Player;
            if (pl == null || !pl.alive || Ended != null) return "The player cannot act right now.";
            var t = Unit(targetId);
            if (t == null || !t.alive) return "Nothing to attack there.";
            if (!string.IsNullOrEmpty(t.team) && t.team == pl.team) return "That unit is on your team.";
            if (Vec2.Distance(pl.pos, t.pos) > Reach(pl, t) && Nav.FindPath(pl.pos, t.pos) == null)
            {
                Emit("path", "No walkable route to " + t.name + ".", pl.id, t.id);
                return t.name + " cannot be reached from here: no walkable route.";
            }
            pl.targetId = t.id;
            pl.state = "chasing";
            pl.path = new List<Vec2>();
            return null;
        }

        public string Stop()
        {
            var pl = Player;
            if (pl == null || !pl.alive || Ended != null) return "The player cannot act right now.";
            pl.path = new List<Vec2>();
            pl.state = "idle";
            pl.targetId = null;
            return null;
        }

        public string Interact(string entityId)
        {
            var pl = Player;
            if (pl == null || !pl.alive || Ended != null) return "The player cannot act right now.";
            return DoInteract(pl, entityId);
        }

        public string Buy(string vendorId, string itemId)
        {
            var pl = Player;
            if (pl == null || !pl.alive || Ended != null) return "The player cannot act right now.";
            return DoBuy(pl, vendorId, itemId);
        }

        public void Step(double dt = 0.05)
        {
            if (Ended != null) return;
            Time = JsRound((Time + dt) * 1e6) / 1e6;
            ProcessSpawners();
            ProcessRespawns();
            ProcessTimeRules();
            foreach (var u in Units.ToList())
            {
                if (!u.alive) continue;
                u.buffs = u.buffs.Where(b => b.until > Time).ToList();
                u.attackCooldown = Math.Max(0, u.attackCooldown - dt);
                switch (u.kind)
                {
                    case "player": UpdatePlayer(u, dt); break;
                    case "monster":
                    case "boss": UpdateMonster(u, dt); break;
                    case "minion": UpdateMinion(u, dt); break;
                    case "turret": UpdateTurret(u); break;
                }
            }
            UpdateZones(dt);
        }

        public void Run(double seconds, double dt = 0.05)
        {
            int steps = (int)JsRound(seconds / dt);
            for (int i = 0; i < steps && Ended == null; i++) Step(dt);
        }

        /// <summary>Plain-language history of one unit (rule debugging).</summary>
        public List<SimEvent> Explain(string unitId)
        {
            return Log.Where(e => e.subjectId == unitId || e.otherId == unitId).ToList();
        }

        // ------------------------------------------------------------------ spawning

        void ProcessSpawners()
        {
            foreach (var s in monsterSpawners)
            {
                var due = s.pending.Where(p => p.Key <= Time).ToList();
                if (due.Count == 0) continue;
                s.pending = s.pending.Where(p => p.Key > Time).ToList();
                foreach (var d in due)
                {
                    string kind = s.entity.typeId == "boss" ? "boss" : "monster";
                    var u = MakeUnit(kind, s.entity);
                    int count = Math.Max(1, (int)JsRound(Props.Num(s.entity.props, "spawnCount", 1)));
                    Vec2 home;
                    if (count > 1)
                    {
                        double a = ((double)d.Value / count) * Math.PI * 2;
                        var c = EntityPos(s.entity);
                        home = Nav.NearestWalkable(new Vec2(c.x + Math.Cos(a) * 1.2, c.y + Math.Sin(a) * 1.2), 4) ?? u.home;
                    }
                    else home = Nav.NearestWalkable(u.home, 4) ?? u.home;
                    u.home = home;
                    u.pos = home;
                    u.name = count > 1 ? s.entity.name + " " + (d.Value + 1) : s.entity.name;
                    AddUnit(u, null);
                }
            }
            foreach (var s in minionSpawners)
            {
                if (Time < s.nextWave) continue;
                s.waves++;
                s.nextWave += Math.Max(1, Props.Num(s.entity.props, "waveInterval", 30));
                string pathId = Props.Str(s.entity.props, "pathId", "");
                var path = Manifest.paths.FirstOrDefault(p => p.id == pathId);
                var lane = path != null ? path.points.Select(p => Coords.FromEngine(p, Manifest.mapHeight)).ToList() : new List<Vec2>();
                int count = Math.Max(1, (int)JsRound(Props.Num(s.entity.props, "minionsPerWave", 3)));
                for (int i = 0; i < count; i++)
                {
                    var u = MakeUnit("minion", s.entity);
                    u.name = (string.IsNullOrEmpty(s.entity.team) ? "Neutral" : s.entity.team) + " minion " + s.waves + "." + (i + 1);
                    u.maxHp = Props.Num(s.entity.props, "minionHp", 300);
                    u.hp = u.maxHp;
                    u.damage = Props.Num(s.entity.props, "minionDamage", 12);
                    u.moveSpeed = Props.Num(s.entity.props, "minionSpeed", 3.2);
                    u.attackRange = Props.Num(s.entity.props, "minionAttackRange", 1.8);
                    u.aggroRange = Props.Num(s.entity.props, "minionAggroRange", 6);
                    u.armor = 0;
                    u.attackSpeed = 1;
                    u.xpReward = Props.Num(s.entity.props, "xpReward", 20);
                    u.goldReward = Props.Num(s.entity.props, "goldReward", 15);
                    u.lanePoints = lane;
                    u.laneIndex = 0;
                    u.radius = 0.5;
                    var start = EntityPos(s.entity);
                    var off = Nav.NearestWalkable(new Vec2(start.x + (i - (count - 1) / 2.0) * 0.9, start.y), 4) ?? start;
                    u.pos = off;
                    u.home = off;
                    u.state = lane.Count > 0 ? "lane" : "idle";
                    if (lane.Count == 0 && i == 0) Emit("path", s.entity.name + " has no path, so its minions stand still.", u.id);
                    AddUnit(u, i == 0 ? s.entity.name + " sent wave " + s.waves + " (" + count + " minions)." : u.name + " spawned.");
                }
            }
        }

        void ProcessRespawns()
        {
            var due = respawnQueue.Where(r => r.at <= Time).ToList();
            if (due.Count == 0) return;
            respawnQueue = respawnQueue.Where(r => r.at > Time).ToList();
            foreach (var r in due)
            {
                var u = Unit(r.unitId);
                if (u == null) continue;
                u.alive = true;
                u.hp = u.maxHp;
                u.state = "idle";
                u.targetId = null;
                u.path = new List<Vec2>();
                u.buffs = new List<Buff>();
                if (u.kind == "player")
                {
                    var spawn = Manifest.entities.FirstOrDefault(e => e.typeId == "player-spawn" && e.team == u.team) ?? Manifest.entities.FirstOrDefault(e => e.typeId == "player-spawn");
                    if (spawn != null) u.pos = Nav.NearestWalkable(EntityPos(spawn), 4) ?? EntityPos(spawn);
                }
                else u.pos = u.home;
                Emit("respawn", u.name + " respawned.", u.id);
                FireRules("entity.spawned", new RuleContext { subject = u });
            }
        }

        void ProcessTimeRules()
        {
            foreach (var r in Manifest.rules)
            {
                if (r.triggerType != "match.time") continue;
                double at = Props.Num(r.triggerProps, "seconds", 0);
                double every = Props.Num(r.triggerProps, "repeatEvery", 0);
                double last;
                bool fired = firedTimeRules.TryGetValue(r.id, out last);
                double next = !fired ? at : every > 0 ? last + every : double.PositiveInfinity;
                if (Time + 1e-9 >= next)
                {
                    firedTimeRules[r.id] = next;
                    RunRule(r, new RuleContext());
                }
            }
        }

        // ------------------------------------------------------------------ movement & combat

        double Speed(SimUnit u) { return StatWithBuffs(u, "moveSpeed", u.moveSpeed); }

        double StatWithBuffs(SimUnit u, string stat, double v)
        {
            foreach (var b in u.buffs) if (b.stat == stat) v = b.mode == "percent" ? v * (1 + b.amount) : v + b.amount;
            return Math.Max(0, v);
        }

        bool MoveAlongPath(SimUnit u, double dt)
        {
            double budget = Speed(u) * dt;
            while (budget > 0 && u.path.Count > 0)
            {
                var next = u.path[0];
                double d = Vec2.Distance(u.pos, next);
                var prev = u.pos;
                if (d <= budget)
                {
                    u.pos = next;
                    if (!CanStand(u, prev)) return false;
                    u.path.RemoveAt(0);
                    budget -= d;
                }
                else
                {
                    u.pos = new Vec2(u.pos.x + (next.x - u.pos.x) / d * budget, u.pos.y + (next.y - u.pos.y) / d * budget);
                    if (!CanStand(u, prev)) return false;
                    budget = 0;
                }
            }
            return u.path.Count == 0;
        }

        bool CanStand(SimUnit u, Vec2 prev)
        {
            foreach (var zt in zoneTris)
            {
                if (zt.zone.zoneType != "restricted") continue;
                string allowed = Props.Str(zt.zone.props, "allowedTeam", "");
                if (string.IsNullOrEmpty(allowed) || u.team == allowed) continue;
                if (InTris(u.pos, zt.tris) && !InTris(prev, zt.tris))
                {
                    u.pos = prev;
                    u.path = new List<Vec2>();
                    if (u.state == "moving") u.state = "idle";
                    Emit("blocked", u.name + " cannot enter " + zt.zone.name + ": only team " + allowed + " may enter.", u.id);
                    return false;
                }
            }
            return true;
        }

        void MoveToward(SimUnit u, Vec2 target, double dt)
        {
            u.pathAge += dt;
            bool hasLast = u.path.Count > 0;
            if (!hasLast || u.pathAge > 0.5 || Vec2.Distance(u.path[u.path.Count - 1], target) > 1)
            {
                u.pathAge = 0;
                u.path = Nav.FindPath(u.pos, target) ?? new List<Vec2>();
            }
            MoveAlongPath(u, dt);
        }

        static bool IsNeutral(SimUnit u) { return u.kind == "monster" || u.kind == "boss"; }

        bool IsEnemy(SimUnit a, SimUnit b)
        {
            if (!b.alive || a.id == b.id) return false;
            if (b.kind == "structure" && !b.destructible) return false;
            if (IsNeutral(a)) return b.kind == "player" || b.id == a.lastAttackerId;
            if (IsNeutral(b)) return a.kind == "player";
            return !string.IsNullOrEmpty(a.team) && !string.IsNullOrEmpty(b.team) && a.team != b.team;
        }

        double Reach(SimUnit a, SimUnit b) { return a.attackRange + b.radius; }

        void TryAttack(SimUnit a, SimUnit t)
        {
            if (a.attackCooldown > 0 || a.damage <= 0) return;
            a.attackCooldown = 1 / Math.Max(0.05, StatWithBuffs(a, "attackSpeed", a.attackSpeed));
            ApplyDamage(t, StatWithBuffs(a, "damage", a.damage), a, false);
        }

        BuildZone InSafeZone(SimUnit u)
        {
            if (u.kind != "player") return null;
            foreach (var zt in zoneTris)
            {
                if (zt.zone.zoneType != "safe") continue;
                string team = Props.Str(zt.zone.props, "protectedTeam", "");
                if (!string.IsNullOrEmpty(team) && team != u.team) continue;
                if (InTris(u.pos, zt.tris)) return zt.zone;
            }
            return null;
        }

        public void ApplyDamage(SimUnit t, double amount, SimUnit source, bool ignoreArmor)
        {
            if (!t.alive) return;
            if (t.kind == "structure" && !t.destructible) return;
            var safe = InSafeZone(t);
            if (safe != null)
            {
                if (source != null && !Log.Any(e => e.kind == "blocked" && e.subjectId == t.id && Time - e.t < 1))
                    Emit("blocked", t.name + " took no damage from " + source.name + ": inside safe zone " + safe.name + ".", t.id, source.id);
                return;
            }
            double armor = ignoreArmor ? 0 : StatWithBuffs(t, "armor", t.armor);
            t.hp -= amount * 100 / (100 + armor);
            if (source != null)
            {
                t.lastAttackerId = source.id;
                if (IsNeutral(t) && t.state == "idle" && t.aggression != "passive")
                {
                    t.targetId = source.id;
                    t.state = "chasing";
                    Emit("aggro", t.name + " fights back against " + source.name + ".", t.id, source.id);
                }
            }
            if (t.hp <= 0) Kill(t, source);
        }

        void Kill(SimUnit t, SimUnit killer)
        {
            t.hp = 0;
            t.alive = false;
            t.state = "dead";
            t.path = new List<Vec2>();
            t.targetId = null;
            Emit("death", t.name + " died" + (killer != null ? " (killed by " + killer.name + ")" : "") + ".", t.id, killer != null ? killer.id : null);
            if (killer != null && killer.kind == "player")
            {
                if (t.goldReward > 0) GiveCurrency(killer, "gold", t.goldReward, "for killing " + t.name);
                if (t.xpReward > 0)
                {
                    killer.xp += t.xpReward;
                    Emit("reward", killer.name + " gained " + Fmt(t.xpReward) + " experience for killing " + t.name + ".", killer.id, t.id);
                }
                if (!string.IsNullOrEmpty(t.lootTableId)) RollLoot(t.lootTableId, killer);
            }
            pendingRespawnOverride.Remove(t.id);
            FireRules("entity.died", new RuleContext { subject = t, killer = killer });
            if (t.kind == "player") FireRules("player.died", new RuleContext { subject = t, killer = killer });
            if (Ended != null) return;
            if (IsNeutral(t) || t.kind == "player")
            {
                double ov;
                double delay = pendingRespawnOverride.TryGetValue(t.id, out ov) ? ov : t.kind == "player" ? Manifest.player.respawnTime : Props.Num(SpawnerProps(t), "respawnTime", 60);
                if (delay > 0) respawnQueue.Add(new Respawn { at = Time + delay, unitId = t.id });
                else Emit("respawn", t.name + " will not respawn (respawn time is 0).", t.id);
            }
        }

        List<BuildProp> SpawnerProps(SimUnit u)
        {
            var e = Manifest.Entity(u.spawnerId);
            return e != null ? e.props : new List<BuildProp>();
        }

        SimUnit PickTarget(SimUnit u, double range, Vec2 center, Func<SimUnit, bool> filter = null)
        {
            var candidates = Units.Where(t => IsEnemy(u, t) && Vec2.Distance(center, t.pos) <= range + t.radius && (filter == null || filter(t))).ToList();
            if (candidates.Count == 0) return null;
            if (u.targetPriority == "lowest-hp") return candidates.OrderBy(c => c.hp).First();
            if (u.targetPriority == "first-attacker" && !string.IsNullOrEmpty(u.lastAttackerId))
            {
                var f = candidates.FirstOrDefault(c => c.id == u.lastAttackerId);
                if (f != null) return f;
            }
            if (u.targetPriority == "minions-first")
            {
                var minions = candidates.Where(c => c.kind == "minion").ToList();
                if (minions.Count > 0) return minions.OrderBy(c => Vec2.Distance(u.pos, c.pos)).First();
            }
            return candidates.OrderBy(c => Vec2.Distance(u.pos, c.pos)).First();
        }

        void UpdatePlayer(SimUnit u, double dt)
        {
            if (u.state == "moving")
            {
                if (MoveAlongPath(u, dt)) u.state = "idle";
            }
            else if (u.state == "chasing")
            {
                var t = Unit(u.targetId);
                if (t == null || !t.alive)
                {
                    u.state = "idle";
                    u.targetId = null;
                    return;
                }
                if (Vec2.Distance(u.pos, t.pos) <= Reach(u, t))
                {
                    u.path = new List<Vec2>();
                    TryAttack(u, t);
                }
                else MoveToward(u, t.pos, dt);
            }
        }

        void UpdateMonster(SimUnit u, double dt)
        {
            double fromHome = Vec2.Distance(u.pos, u.home);
            if (u.state == "returning")
            {
                if (u.path.Count == 0) u.path = Nav.FindPath(u.pos, u.home) ?? new List<Vec2>();
                bool arrived = MoveAlongPath(u, dt) || Vec2.Distance(u.pos, u.home) < 0.3;
                if (arrived)
                {
                    u.state = "idle";
                    u.path = new List<Vec2>();
                    if (u.resetOnLeash && u.hp < u.maxHp)
                    {
                        u.hp = u.maxHp;
                        Emit("reset", u.name + " returned home and healed to full HP.", u.id);
                    }
                }
                return;
            }
            if (u.state == "chasing")
            {
                var t = Unit(u.targetId);
                if (fromHome > u.leashRange)
                {
                    Emit("leash", u.name + " stopped chasing " + (t != null ? t.name : "its target") + ": it was " + fromHome.ToString("0.0", CultureInfo.InvariantCulture) + " m from home (leash range " + Fmt(u.leashRange) + " m).", u.id, t != null ? t.id : null);
                    u.state = "returning";
                    u.targetId = null;
                    u.path = new List<Vec2>();
                    return;
                }
                if (t == null || !t.alive)
                {
                    u.targetId = null;
                    u.state = fromHome > 0.5 ? "returning" : "idle";
                    u.path = new List<Vec2>();
                    return;
                }
                if (Vec2.Distance(u.pos, t.pos) <= Reach(u, t))
                {
                    u.path = new List<Vec2>();
                    TryAttack(u, t);
                }
                else MoveToward(u, t.pos, dt);
                return;
            }
            if (u.aggression != "aggressive") return;
            var target = PickTarget(u, u.aggroRange, u.pos, c => Vec2.Distance(u.home, c.pos) <= u.leashRange);
            if (target != null)
            {
                u.targetId = target.id;
                u.state = "chasing";
                Emit("aggro", u.name + " attacks " + target.name + ": it came within " + Vec2.Distance(u.pos, target.pos).ToString("0.0", CultureInfo.InvariantCulture) + " m (aggro range " + Fmt(u.aggroRange) + " m).", u.id, target.id);
            }
        }

        void UpdateMinion(SimUnit u, double dt)
        {
            var current = Unit(u.targetId);
            if (current != null && (!current.alive || Vec2.Distance(u.pos, current.pos) > u.aggroRange * 1.6))
            {
                u.targetId = null;
                u.state = u.lanePoints.Count > 0 ? "lane" : "idle";
                u.path = new List<Vec2>();
            }
            if (string.IsNullOrEmpty(u.targetId))
            {
                var nt = PickTarget(u, u.aggroRange, u.pos);
                if (nt != null)
                {
                    u.targetId = nt.id;
                    u.state = "chasing";
                    u.path = new List<Vec2>();
                }
            }
            var t = Unit(u.targetId);
            if (t != null)
            {
                if (Vec2.Distance(u.pos, t.pos) <= Reach(u, t))
                {
                    u.path = new List<Vec2>();
                    TryAttack(u, t);
                }
                else MoveToward(u, t.pos, dt);
                return;
            }
            if (u.state == "lane" && u.laneIndex < u.lanePoints.Count)
            {
                var wp = u.lanePoints[u.laneIndex];
                if (Vec2.Distance(u.pos, wp) < 1.0)
                {
                    u.laneIndex++;
                    u.path = new List<Vec2>();
                    if (u.laneIndex >= u.lanePoints.Count)
                    {
                        u.state = "idle";
                        Emit("path", u.name + " reached the end of its path.", u.id);
                    }
                    return;
                }
                if (u.path.Count == 0)
                {
                    var p = Nav.FindPath(u.pos, wp);
                    if (p == null)
                    {
                        Emit("path", u.name + " cannot reach point " + (u.laneIndex + 1) + " of its path: no walkable route. It skips that point.", u.id);
                        u.laneIndex++;
                        return;
                    }
                    u.path = p;
                }
                MoveAlongPath(u, dt);
            }
        }

        void UpdateTurret(SimUnit u)
        {
            var t = Unit(u.targetId);
            if (t == null || !t.alive || Vec2.Distance(u.pos, t.pos) > u.attackRange + t.radius)
            {
                t = PickTarget(u, u.attackRange, u.pos);
                u.targetId = t != null ? t.id : null;
            }
            if (t != null) TryAttack(u, t);
        }

        // ------------------------------------------------------------------ zones

        static bool InTris(Vec2 p, List<Vec2[]> tris)
        {
            foreach (var t in tris) if (Geometry.InTriangle(p, t[0], t[1], t[2])) return true;
            return false;
        }

        public List<BuildZone> ZonesAt(Vec2 p)
        {
            return zoneTris.Where(z => InTris(p, z.tris)).Select(z => z.zone).ToList();
        }

        BuildZone ZoneById(string id)
        {
            foreach (var z in Manifest.zones) if (z.id == id) return z;
            return null;
        }

        void UpdateZones(double dt)
        {
            foreach (var u in Units.ToList())
            {
                if (!u.alive) continue;
                var now = ZonesAt(u.pos).Select(z => z.id).ToList();
                foreach (var id in now)
                {
                    if (u.zones.Contains(id)) continue;
                    var zone = ZoneById(id);
                    if (u.kind == "player") Emit("zone-enter", u.name + " entered " + zone.name + ".", u.id);
                    FireRules("zone.entered", new RuleContext { subject = u, zone = zone });
                }
                foreach (var id in u.zones)
                {
                    if (now.Contains(id)) continue;
                    var zone = ZoneById(id);
                    if (u.kind == "player") Emit("zone-exit", u.name + " left " + zone.name + ".", u.id);
                    FireRules("zone.exited", new RuleContext { subject = u, zone = zone });
                }
                u.zones = now;
                foreach (var id in now)
                {
                    var zone = ZoneById(id);
                    if (zone.zoneType == "healing")
                    {
                        string team = Props.Str(zone.props, "team", "");
                        if (string.IsNullOrEmpty(team) || team == u.team) u.hp = Math.Min(u.maxHp, u.hp + Props.Num(zone.props, "healPerSecond", 40) * dt);
                    }
                }
            }
        }

        // ------------------------------------------------------------------ interaction

        string DoInteract(SimUnit pl, string entityId)
        {
            var e = Manifest.Entity(entityId);
            if (e == null) return "Nothing to interact with.";
            double range = Props.Num(e.props, "interactionRange", 2);
            double d = Vec2.Distance(pl.pos, EntityPos(e));
            if (d > range + 0.5) return "Too far away (" + d.ToString("0.0", CultureInfo.InvariantCulture) + " m, need " + Fmt(range) + " m).";
            Emit("interact", pl.name + " used " + e.name + ".", pl.id);
            switch (e.typeId)
            {
                case "npc":
                    Say(e.name + ": " + Props.Str(e.props, "dialogue", "..."));
                    break;
                case "interaction-point":
                    {
                        string m = Props.Str(e.props, "message", "");
                        if (m.Length > 0) Say(m);
                        break;
                    }
                case "treasure-chest":
                    {
                        double ready;
                        if (!chestReadyAt.TryGetValue(e.id, out ready)) ready = 0;
                        if (double.IsPositiveInfinity(ready) || Time < ready) return "The chest is empty right now.";
                        double gold = Props.Num(e.props, "goldReward", 0);
                        if (gold > 0) GiveCurrency(pl, "gold", gold, "from " + e.name);
                        string lt = Props.Str(e.props, "lootTableId", "");
                        if (lt.Length > 0) RollLoot(lt, pl);
                        double refill = Props.Num(e.props, "respawnTime", 0);
                        chestReadyAt[e.id] = refill > 0 ? Time + refill : double.PositiveInfinity;
                        break;
                    }
                case "portal":
                    {
                        var target = Manifest.Entity(Props.Str(e.props, "targetEntityId", ""));
                        if (target == null) return "This portal has no destination.";
                        var dest = Nav.NearestWalkable(EntityPos(target), 5);
                        if (!dest.HasValue) return "The destination is not walkable.";
                        pl.pos = dest.Value;
                        pl.path = new List<Vec2>();
                        pl.state = "idle";
                        Emit("interact", pl.name + " travelled through " + e.name + " to " + target.name + ".", pl.id);
                        break;
                    }
                case "vendor":
                    {
                        var names = Props.List(e.props, "inventory").Select(id => { var it = Manifest.items.FirstOrDefault(i => i.id == id); return it != null ? it.name : id; }).ToList();
                        Say(names.Count > 0 ? e.name + " sells: " + string.Join(", ", names) + "." : e.name + " has nothing for sale.");
                        break;
                    }
            }
            var pseudo = MakeUnit("structure", e);
            pseudo.id = e.id;
            pseudo.kind = e.typeId;
            FireRules("entity.interacted", new RuleContext { subject = pseudo, player = pl });
            return null;
        }

        string DoBuy(SimUnit pl, string vendorId, string itemId)
        {
            var v = Manifest.entities.FirstOrDefault(x => x.id == vendorId && x.typeId == "vendor");
            if (v == null) return "No such vendor.";
            double d = Vec2.Distance(pl.pos, EntityPos(v));
            if (d > Props.Num(v.props, "interactionRange", 4) + 0.5) return "Walk closer to the vendor first.";
            if (!Props.List(v.props, "inventory").Contains(itemId)) return "This vendor does not sell that item.";
            if (Props.Str(v.props, "purchaseRestriction", "anyone") == "same-team" && !string.IsNullOrEmpty(v.team) && v.team != pl.team) return "Only team " + v.team + " can buy here.";
            var item = Manifest.items.FirstOrDefault(i => i.id == itemId);
            if (item == null) return "Unknown item.";
            double price = JsRound(item.price * Props.Num(v.props, "priceMultiplier", 1));
            double have = pl.Currency("gold");
            if (have < price) return "Not enough gold (" + Fmt(have) + " of " + Fmt(price) + ").";
            pl.currencies["gold"] = have - price;
            pl.gold = pl.currencies["gold"];
            pl.inventory.Add(item.id);
            Emit("reward", pl.name + " bought " + item.name + " for " + Fmt(price) + " gold.", pl.id);
            return null;
        }

        // ------------------------------------------------------------------ rewards

        void GiveCurrency(SimUnit u, string currencyId, double amount, string why)
        {
            u.currencies[currencyId] = u.Currency(currencyId) + amount;
            if (currencyId == "gold") u.gold = u.currencies[currencyId];
            var c = Manifest.currencies.FirstOrDefault(x => x.id == currencyId);
            Emit("reward", u.name + " received " + Fmt(amount) + " " + (c != null ? c.name : currencyId) + " " + why + ".", u.id);
        }

        void RollLoot(string tableId, SimUnit to)
        {
            var table = Manifest.lootTables.FirstOrDefault(l => l.id == tableId);
            if (table == null) return;
            foreach (var e in table.entries)
            {
                if (rng.Next() > e.chance) continue;
                int qty = (int)(e.min + Math.Floor(rng.Next() * (e.max - e.min + 1)));
                if (qty <= 0) continue;
                if (e.kind == "currency") GiveCurrency(to, e.refId, qty, "from " + table.name);
                else
                {
                    for (int i = 0; i < qty; i++) to.inventory.Add(e.refId);
                    var it = Manifest.items.FirstOrDefault(x => x.id == e.refId);
                    Emit("reward", to.name + " received " + qty + " x " + (it != null ? it.name : e.refId) + " from " + table.name + ".", to.id);
                }
            }
        }

        void Say(string text)
        {
            Messages.Add(new SimMessage { t = Time, text = text });
            Emit("message", text, null);
        }

        void Emit(string kind, string text, string subjectId, string otherId = null, string ruleId = null)
        {
            var e = new SimEvent { t = Time, kind = kind, text = text, subjectId = subjectId, otherId = otherId, ruleId = ruleId };
            Log.Add(e);
            if (OnEvent != null) OnEvent(e);
        }

        /// <summary>Formats a number the way JavaScript prints it in a template string (shortest round-trip form).</summary>
        internal static string Fmt(double v)
        {
            if (v == Math.Floor(v) && Math.Abs(v) < 1e15) return ((long)v).ToString(CultureInfo.InvariantCulture);
            return v.ToString("R", CultureInfo.InvariantCulture);
        }

        /// <summary>JavaScript Math.round: halves round towards positive infinity (C# Math.Round rounds them to even).</summary>
        internal static double JsRound(double v)
        {
            return Math.Floor(v + 0.5);
        }

        // ------------------------------------------------------------------ rules

        void FireRules(string trigger, RuleContext ctx)
        {
            foreach (var r in Manifest.rules.ToList()) if (r.triggerType == trigger) RunRule(r, ctx);
        }

        bool SubjectMatches(BuildRule r, RuleContext ctx)
        {
            string want = Props.Str(r.triggerProps, "subjectType", "any");
            if (want == "any" || ctx.subject == null) return true;
            if (r.triggerType == "entity.interacted")
            {
                if (ctx.subject.kind == want) return true;
                var e = Manifest.Entity(ctx.subject.entityId);
                return e != null && e.typeId == want;
            }
            return ctx.subject.kind == want;
        }

        bool InScope(string level, string scopeId, string templateId, RuleContext ctx)
        {
            switch (level)
            {
                case "project":
                case "mode":
                case "map":
                    return true;
                case "zone":
                    {
                        if (ctx.zone != null) return ctx.zone.id == scopeId;
                        var s = ctx.subject ?? ctx.player;
                        if (s == null) return false;
                        var z = zoneTris.FirstOrDefault(x => x.zone.id == scopeId);
                        return z != null && InTris(s.pos, z.tris);
                    }
                case "entity":
                    {
                        var s = ctx.subject;
                        if (s == null) return false;
                        return (!string.IsNullOrEmpty(scopeId) && (s.entityId == scopeId || s.spawnerId == scopeId)) || (!string.IsNullOrEmpty(templateId) && s.templateId == templateId);
                    }
                default:
                    return false;
            }
        }

        void RunRule(BuildRule r, RuleContext ctx)
        {
            if (!SubjectMatches(r, ctx)) return;
            if (r.triggerType.StartsWith("zone.", StringComparison.Ordinal))
            {
                string zid = Props.Str(r.triggerProps, "zoneId", "");
                if (zid.Length > 0 && (ctx.zone == null || ctx.zone.id != zid)) return;
            }
            if (!InScope(r.scopeLevel, r.scopeId, r.scopeTemplateId, ctx)) return;
            foreach (var oid in r.overriddenBy)
            {
                var o = Manifest.rules.FirstOrDefault(x => x.id == oid);
                if (o != null && InScope(o.scopeLevel, o.scopeId, o.scopeTemplateId, ctx))
                {
                    Emit("rule-skipped", "Rule \"" + r.name + "\" was replaced here by \"" + o.name + "\".", ctx.subject != null ? ctx.subject.id : null, null, r.id);
                    return;
                }
            }
            if (!r.supported)
            {
                if (warnedRules.Add(r.id))
                    Emit("rule-skipped", "Rule \"" + r.name + "\" is not executable yet (" + (string.IsNullOrEmpty(r.unsupportedReason) ? "unsupported parts" : r.unsupportedReason) + "); it was not run.", null, null, r.id);
                return;
            }
            var results = r.conditions.Select(c => { bool v = CheckCondition(c.type, c.props, ctx); return c.negate ? !v : v; }).ToList();
            bool pass = r.conditions.Count == 0 || (r.conditionMode == "all" ? results.All(x => x) : results.Any(x => x));
            if (!pass)
            {
                var failed = r.conditions.Where((c, i) => !results[i]).Select(c => !string.IsNullOrEmpty(c.label) ? c.label : ConditionLabel(c.type)).ToList();
                Emit("rule-skipped", "Rule \"" + r.name + "\" did not run: " + string.Join(", ", failed) + " " + (failed.Count > 1 ? "were" : "was") + " not true.", ctx.subject != null ? ctx.subject.id : null, null, r.id);
                return;
            }
            var done = new List<string>();
            foreach (var a in r.actions) done.Add(RunAction(a.type, a.props, ctx, r));
            var effects = done.Where(x => !string.IsNullOrEmpty(x)).ToList();
            Emit("rule", "Rule \"" + r.name + "\" ran: " + (effects.Count > 0 ? string.Join("; ", effects) : "no effect") + ".", ctx.subject != null ? ctx.subject.id : null, ctx.killer != null ? ctx.killer.id : null, r.id);
        }

        static string ConditionLabel(string type)
        {
            switch (type)
            {
                case "killer.isPlayer": return "the killer is a player";
                case "subject.team": return "the unit belongs to a team";
                case "killer.team": return "the killer belongs to a team";
                case "subject.template": return "the unit uses a template";
                case "random.chance": return "a random chance succeeds";
                case "player.hasCurrency": return "the player has enough currency";
                case "match.timeAtLeast": return "the match has lasted at least";
                default: return type;
            }
        }

        bool CheckCondition(string type, List<BuildProp> props, RuleContext ctx)
        {
            switch (type)
            {
                case "killer.isPlayer": return ctx.killer != null && ctx.killer.kind == "player";
                case "subject.team": return ctx.subject != null && ctx.subject.team == Props.Str(props, "team", "");
                case "killer.team": return ctx.killer != null && ctx.killer.team == Props.Str(props, "team", "");
                case "subject.template": return ctx.subject != null && ctx.subject.templateId == Props.Str(props, "templateId", "");
                case "random.chance": return rng.Next() * 100 < Props.Num(props, "percent", 50);
                case "player.hasCurrency":
                    {
                        var p = ctx.player ?? (ctx.subject != null && ctx.subject.kind == "player" ? ctx.subject : null);
                        return p != null && p.Currency(Props.Str(props, "currencyId", "gold")) >= Props.Num(props, "amount", 0);
                    }
                case "match.timeAtLeast": return Time >= Props.Num(props, "seconds", 0);
                default: return false;
            }
        }

        List<SimUnit> Recipients(List<BuildProp> props, RuleContext ctx)
        {
            switch (Props.Str(props, "recipient", "killer"))
            {
                case "killer": return ctx.killer != null ? new List<SimUnit> { ctx.killer } : new List<SimUnit>();
                case "subject": return ctx.subject != null && Unit(ctx.subject.id) != null ? new List<SimUnit> { ctx.subject } : new List<SimUnit>();
                case "killer-team": return ctx.killer != null ? Units.Where(u => u.kind == "player" && u.team == ctx.killer.team).ToList() : new List<SimUnit>();
                case "all-players": return Units.Where(u => u.kind == "player").ToList();
                default: return new List<SimUnit>();
            }
        }

        SimUnit Target(List<BuildProp> props, RuleContext ctx)
        {
            string t = Props.Str(props, "target", "subject");
            var u = t == "killer" ? ctx.killer : t == "player" ? ctx.player : ctx.subject;
            return u != null && Unit(u.id) != null ? u : null;
        }

        string RunAction(string type, List<BuildProp> props, RuleContext ctx, BuildRule rule)
        {
            switch (type)
            {
                case "currency.award":
                    {
                        double amount = Props.Num(props, "amount", 0);
                        string cur = Props.Str(props, "currencyId", "gold");
                        var to = Recipients(props, ctx);
                        foreach (var u in to) GiveCurrency(u, cur, amount, "(rule \"" + rule.name + "\")");
                        return to.Count > 0 ? "gave " + Fmt(amount) + " " + cur + " to " + string.Join(", ", to.Select(u => u.name)) : "no one to give currency to";
                    }
                case "xp.grant":
                    {
                        double amount = Props.Num(props, "amount", 0);
                        var to = Recipients(props, ctx);
                        foreach (var u in to) u.xp += amount;
                        return to.Count > 0 ? "granted " + Fmt(amount) + " experience to " + string.Join(", ", to.Select(u => u.name)) : "no one to grant experience to";
                    }
                case "loot.roll":
                    {
                        var to = Recipients(props, ctx);
                        foreach (var u in to) RollLoot(Props.Str(props, "lootTableId", ""), u);
                        return "rolled loot for " + (to.Count > 0 ? string.Join(", ", to.Select(u => u.name)) : "no one");
                    }
                case "buff.apply":
                    {
                        var u = Target(props, ctx);
                        var b = Manifest.buffs.FirstOrDefault(x => x.id == Props.Str(props, "buffId", ""));
                        if (u == null || b == null) return "no buff target";
                        u.buffs.Add(new Buff { buffId = b.id, stat = b.stat, amount = b.amount, mode = b.mode, until = Time + b.duration });
                        return "applied " + b.name + " to " + u.name + " for " + Fmt(b.duration) + " s";
                    }
                case "unit.heal":
                    {
                        var u = Target(props, ctx);
                        if (u == null) return "no one to heal";
                        u.hp = Math.Min(u.maxHp, u.hp + Props.Num(props, "amount", 0));
                        return "healed " + u.name;
                    }
                case "unit.damage":
                    {
                        var u = Target(props, ctx);
                        if (u == null) return "no one to damage";
                        ApplyDamage(u, Props.Num(props, "amount", 0), null, true);
                        return "damaged " + u.name;
                    }
                case "respawn.schedule":
                    {
                        if (ctx.subject == null) return "";
                        double delay = Props.Num(props, "delay", 30);
                        var pending = respawnQueue.FirstOrDefault(q => q.unitId == ctx.subject.id);
                        if (pending != null) pending.at = Time + delay;
                        else pendingRespawnOverride[ctx.subject.id] = delay;
                        return ctx.subject.name + " will respawn after " + Fmt(delay) + " s";
                    }
                case "message.show":
                    {
                        string text = Props.Str(props, "text", "");
                        Say(text);
                        return "showed \"" + text + "\"";
                    }
                case "entity.spawn":
                    {
                        string tplId = Props.Str(props, "templateId", "");
                        int count = Math.Max(1, (int)JsRound(Props.Num(props, "count", 1)));
                        Vec2? at = null;
                        if (Props.Str(props, "at", "subject") == "zone-center" && ctx.zone != null) at = Coords.FromEngine(ctx.zone.center, Manifest.mapHeight);
                        else if (ctx.subject != null) at = ctx.subject.pos;
                        else if (ctx.player != null) at = ctx.player.pos;
                        var source = Manifest.entities.FirstOrDefault(e => e.templateId == tplId && (e.typeId == "monster" || e.typeId == "boss"));
                        if (!at.HasValue || source == null) return "could not spawn (template must be used by a placed monster or boss)";
                        for (int i = 0; i < count; i++)
                        {
                            var u = MakeUnit(source.typeId == "boss" ? "boss" : "monster", source);
                            var p = Nav.NearestWalkable(new Vec2(at.Value.x + i * 0.8, at.Value.y), 4) ?? at.Value;
                            u.pos = p;
                            u.home = p;
                            u.spawnerId = "";
                            AddUnit(u, u.name + " was spawned by rule \"" + rule.name + "\".");
                        }
                        return "spawned " + count + " x " + source.name;
                    }
                case "match.end":
                    {
                        string mode = Props.Str(props, "winner", "killer-team");
                        string winner = "";
                        if (mode == "killer-team") winner = ctx.killer != null ? ctx.killer.team : "";
                        else
                        {
                            string loser = ctx.subject != null ? ctx.subject.team : "";
                            var w = Manifest.teams.FirstOrDefault(t => t.id != loser);
                            winner = w != null ? w.id : "";
                        }
                        var wt = Manifest.teams.FirstOrDefault(t => t.id == winner);
                        string name = wt != null ? wt.name : (string.IsNullOrEmpty(winner) ? "Nobody" : winner);
                        Ended = new MatchResult { winner = winner, t = Time };
                        Say(name + " wins!");
                        Emit("match-end", "The match ended. Winner: " + name + ".", null, null, rule.id);
                        return "ended the match (winner: " + name + ")";
                    }
                default:
                    return "skipped unsupported action " + type;
            }
        }
    }
}
