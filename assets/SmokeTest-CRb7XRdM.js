var e=`using System;
using System.Collections.Generic;
using System.Linq;

namespace EdenStudio.Core
{
    public sealed class SmokeCheck
    {
        public string name;
        public bool ok;
        public string detail;
    }

    /// <summary>
    /// Gameplay smoke test of a map with any navigator: the character walks somewhere reachable, nobody ever
    /// stands inside a wall or water, minions spawn and walk their lanes, and a monster the character attacks
    /// takes damage. Used by EdenVerify with the Unity NavMesh, and by \`npm run unity:check\` with the grid,
    /// so the same thresholds are exercised outside Unity.
    /// </summary>
    public static class SmokeTest
    {
        public const double WalkSeconds = 60;
        public const double FightSeconds = 80;

        public static List<SmokeCheck> Run(BuildManifest m, INavigator nav)
        {
            var checks = new List<SmokeCheck>();
            Action<string, bool, string> check = (name, ok, detail) => checks.Add(new SmokeCheck { name = name, ok = ok, detail = detail });
            var footprint = BlockedFootprint.FromManifest(m);

            // walk: the controllable character crosses the map
            var sim = new Simulation(m, nav, 1);
            var pl = sim.Player;
            if (pl == null)
            {
                check("character walks", false, "the map has no player spawn");
                return checks;
            }
            var start = pl.pos;
            var target = WalkTarget(sim, 40);
            if (target == null)
            {
                check("character walks", false, "no reachable walk target found from the spawn at " + start);
                return checks;
            }
            string moveError = sim.Move(target.Value.x, target.Value.y);
            long positions = 0;
            var violations = new List<string>();
            int maxMinions = 0, deaths = 0;
            double minionTravel = 0;
            double dist = Vec2.Distance(start, target.Value);
            double closest = dist;
            bool wasAlive = true;
            var minionStart = new Dictionary<string, Vec2>();
            int steps = (int)Math.Round(WalkSeconds / 0.05);
            for (int i = 0; i < steps; i++)
            {
                sim.Step();
                var p = sim.Player;
                if (p != null && p.alive) closest = Math.Min(closest, Vec2.Distance(p.pos, target.Value));
                if (p != null && wasAlive && !p.alive) deaths++;
                wasAlive = p != null && p.alive;
                foreach (var u in sim.Units)
                {
                    if (!u.alive || u.kind == "turret" || u.kind == "structure") continue;
                    positions++;
                    var b = footprint.BlockerAt(u.pos);
                    if (b != null && violations.Count < 10) violations.Add(u.name + " inside " + b + " at " + u.pos + " (t=" + sim.Time.ToString("0.00") + ")");
                    if (u.kind == "minion")
                    {
                        Vec2 s0;
                        if (!minionStart.TryGetValue(u.id, out s0)) minionStart[u.id] = u.pos;
                        else minionTravel = Math.Max(minionTravel, Vec2.Distance(s0, u.pos));
                    }
                }
                maxMinions = Math.Max(maxMinions, sim.Units.Count(u => u.kind == "minion" && u.alive));
            }
            check("character walks", moveError == null && closest <= 1.5,
                moveError ?? "from " + start + " to " + target.Value + " (" + dist.ToString("0.0") + " m): came within " + closest.ToString("0.0") + " m" + (deaths > 0 ? ", defeated " + deaths + "×" : ""));
            check("no unit inside walls or water", violations.Count == 0 && positions > 0, positions + " unit positions checked over " + WalkSeconds + " s" + (violations.Count > 0 ? "; " + string.Join("; ", violations.ToArray()) : ""));

            if (m.entities.Any(e => e.typeId == "minion-spawner" && e.runtimeSupported))
                check("minions spawn and walk their lanes", maxMinions > 0 && minionTravel >= 5, "up to " + maxMinions + " minions at once, furthest walked " + minionTravel.ToString("0.0") + " m");

            // fight: the character attacks the nearest monster; the monster takes damage
            var sim2 = new Simulation(m, nav, 2);
            var p2 = sim2.Player;
            // monsters with a first-spawn delay (for example a boss at 2:00): wait until one appears
            for (int i = 0; i < 12000 && !sim2.Units.Any(u => (u.kind == "monster" || u.kind == "boss") && u.alive) && sim2.Ended == null; i++) sim2.Step();
            if (!p2.alive) for (int i = 0; i < 2400 && !p2.alive && sim2.Ended == null; i++) sim2.Step();
            var monsters = sim2.Units.Where(u => (u.kind == "monster" || u.kind == "boss") && u.alive).OrderBy(u => Vec2.Distance(u.pos, p2.pos)).ToList();
            var monster = monsters.FirstOrDefault(u => nav.FindPath(p2.pos, u.pos) != null);
            if (monsters.Count > 0 && monster == null)
            {
                string refused = sim2.Attack(monsters[0].id);
                check("monster fights back", false, "none of the " + monsters.Count + " monsters can be reached from the player spawn at " + p2.pos + " (attacking " + monsters[0].name + ": " + (refused ?? "accepted") + ")");
            }
            if (monster != null)
            {
                // fog of war: walk toward the monster until the character can see it
                if (!sim2.CanSee(p2.team, monster))
                {
                    sim2.Move(monster.pos.x, monster.pos.y);
                    for (int i = 0; i < 1200 && p2.alive && monster.alive && !sim2.CanSee(p2.team, monster); i++) sim2.Step();
                }
                string attack = sim2.Attack(monster.id);
                var states = new List<string>();
                double playerHp = p2.hp;
                long positions2 = 0;
                int violations2 = 0;
                int fightSteps = (int)Math.Round(FightSeconds / 0.05);
                for (int i = 0; i < fightSteps && monster.alive && p2.alive; i++)
                {
                    sim2.Step();
                    if (!states.Contains(monster.state)) states.Add(monster.state);
                    foreach (var u in sim2.Units)
                    {
                        if (!u.alive || u.kind == "turret" || u.kind == "structure") continue;
                        positions2++;
                        if (footprint.BlockerAt(u.pos) != null) violations2++;
                    }
                }
                bool hit = !monster.alive || monster.hp < monster.maxHp;
                check("monster fights back", attack == null && hit && violations2 == 0,
                    (attack != null ? "attack refused: " + attack + "; " : "") + monster.name + " " + (monster.alive ? "at " + monster.hp.ToString("0") + "/" + monster.maxHp.ToString("0") + " hp" : "defeated")
                    + ", states seen: " + string.Join(", ", states.ToArray()) + ", character hp " + playerHp.ToString("0") + " → " + p2.hp.ToString("0")
                    + ", " + positions2 + " positions checked, " + violations2 + " inside walls");
            }
            else if (monsters.Count == 0 && m.entities.Any(e => (e.typeId == "monster" || e.typeId == "boss") && e.runtimeSupported))
                check("monster fights back", false, "the map has monsters but none spawned in the simulation");
            return checks;
        }

        /// <summary>
        /// A reachable walkable point up to maxDistance away (at least 8 m), outside the attack range of enemy
        /// turrets and structures and the aggro range of monsters, so walking there is safe.
        /// </summary>
        public static Vec2? WalkTarget(Simulation sim, double maxDistance)
        {
            var m = sim.Manifest;
            var nav = sim.Nav;
            var player = sim.Player;
            if (player == null) return null;
            var candidates = new List<Vec2>();
            foreach (var p in m.paths) foreach (var pt in p.points) candidates.Add(Coords.FromEngine(pt, m.mapHeight));
            foreach (var e in m.entities) if (!e.blocking) candidates.Add(Coords.FromEngine(e.position, m.mapHeight));
            const int grid = 12;
            for (int i = 1; i < grid; i++)
                for (int j = 1; j < grid; j++)
                    candidates.Add(new Vec2(m.mapWidth * i / grid, m.mapHeight * j / grid));
            var hazards = sim.Units
                .Where(u => u.alive && u.id != player.id)
                .Where(u => u.kind == "monster" || u.kind == "boss" || ((u.kind == "turret" || u.kind == "structure") && !string.IsNullOrEmpty(u.team) && u.team != player.team))
                .Select(u => new { pos = u.pos, range = Math.Max(u.aggroRange, u.attackRange) + u.radius + 3 })
                .ToList();
            var ordered = candidates
                .Where(c => nav.IsWalkable(c))
                .Where(c => hazards.All(h => Vec2.Distance(c, h.pos) > h.range))
                .Select(c => new { c, d = Vec2.Distance(c, player.pos) })
                .Where(x => x.d >= 8 && x.d <= maxDistance)
                .OrderByDescending(x => x.d)
                .Take(40);
            foreach (var x in ordered)
                if (nav.FindPath(player.pos, x.c) != null) return x.c;
            return null;
        }
    }
}
`;export{e as default};
//# sourceMappingURL=SmokeTest-CRb7XRdM.js.map