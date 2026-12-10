// Headless parity tests for the C# simulation that ships in the Unity package.
// tools/unity-compile-check.mjs builds manifests with the real TypeScript core, runs the reference
// TypeScript simulation on scripted scenarios, and writes the traces this program compares against.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.Json;
using EdenStudio.Core;

static class Program
{
    static int checks;
    static readonly List<string> failures = new List<string>();
    static readonly JsonSerializerOptions JsonOptions = new JsonSerializerOptions { IncludeFields = true };

    static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("usage: EdenSimTests <scenario-dir>");
            return 2;
        }
        string dir = args[0];
        RngParity(Path.Combine(dir, "rng.json"));
        foreach (var file in Directory.GetFiles(dir, "*.scenario.json").OrderBy(f => f, StringComparer.Ordinal))
        {
            string name = Path.GetFileName(file).Replace(".scenario.json", "");
            try
            {
                RunScenario(dir, name);
            }
            catch (Exception ex)
            {
                Fail(name, "threw " + ex);
            }
            try
            {
                Smoke(dir, name);
            }
            catch (Exception ex)
            {
                Fail(name + " smoke test", "threw " + ex);
            }
        }
        Console.WriteLine();
        Console.WriteLine(checks + " checks, " + failures.Count + " failures");
        foreach (var f in failures.Take(40)) Console.WriteLine("  FAIL " + f);
        return failures.Count == 0 ? 0 : 1;
    }

    static void Check(string scope, bool ok, string message)
    {
        checks++;
        if (!ok) Fail(scope, message);
    }

    static void Fail(string scope, string message)
    {
        failures.Add(scope + ": " + message);
    }

    static string F(double v)
    {
        return v.ToString("0.###", CultureInfo.InvariantCulture);
    }

    static void RngParity(string file)
    {
        using (var doc = JsonDocument.Parse(File.ReadAllText(file)))
        {
            foreach (var entry in doc.RootElement.EnumerateArray())
            {
                uint seed = entry.GetProperty("seed").GetUInt32();
                var rng = new Rng(seed);
                int i = 0;
                foreach (var v in entry.GetProperty("values").EnumerateArray())
                {
                    double got = rng.Next();
                    Check("rng", got == v.GetDouble(), "seed " + seed + " value " + i + ": C# " + got.ToString("R", CultureInfo.InvariantCulture) + " vs TS " + v.GetDouble().ToString("R", CultureInfo.InvariantCulture));
                    i++;
                }
            }
        }
        Console.WriteLine("rng parity: ok");
    }

    /// <summary>The gameplay smoke test EdenVerify runs in Unity (there on the Unity NavMesh), here on the grid.</summary>
    static void Smoke(string dir, string name)
    {
        var manifest = JsonSerializer.Deserialize<BuildManifest>(File.ReadAllText(Path.Combine(dir, name + ".manifest.json")), JsonOptions);
        var results = SmokeTest.Run(manifest, NavGrid.FromManifest(manifest, 0.5));
        foreach (var c in results) Check(name + " smoke test", c.ok, c.name + ": " + c.detail);
        Console.WriteLine(name + " smoke test: " + string.Join("; ", results.Select(c => (c.ok ? "ok " : "FAIL ") + c.name + " (" + c.detail + ")")));
    }

    static Vec2 PlayerPos(Simulation sim)
    {
        return sim.Player.pos;
    }

    static void RunScenario(string dir, string name)
    {
        var manifest = JsonSerializer.Deserialize<BuildManifest>(File.ReadAllText(Path.Combine(dir, name + ".manifest.json")), JsonOptions);
        manifest.Validate();
        using (var scDoc = JsonDocument.Parse(File.ReadAllText(Path.Combine(dir, name + ".scenario.json"))))
        using (var exDoc = JsonDocument.Parse(File.ReadAllText(Path.Combine(dir, name + ".expected.json"))))
        {
            var sc = scDoc.RootElement;
            var expected = exDoc.RootElement;
            var sim = new Simulation(manifest, null, sc.GetProperty("seed").GetInt32(), null, sc.TryGetProperty("autoplay", out var ap) && ap.ValueKind == JsonValueKind.True);
            Check(name, sim.Player != null, "the player spawned");
            var nav = sim.Nav as NavGrid;
            if (nav != null) Check(name, nav.WalkableCount() > 100, "walkable cells > 100 (got " + nav.WalkableCount() + ")");

            var snaps = expected.GetProperty("snapshots").EnumerateArray().ToList();
            var results = expected.GetProperty("results").EnumerateArray().Select(r => r.GetString()).ToList();
            int snapIndex = 0, resultIndex = 0;
            bool wallCrossed = false;
            bool wallBand = sc.TryGetProperty("checks", out var checksEl) && checksEl.TryGetProperty("wallBand", out _);
            var footprint = BlockedFootprint.FromManifest(manifest);
            if (name.StartsWith("navigation", StringComparison.Ordinal))
            {
                // sanity: the footprint really contains the wall and the pond, and not the open floor
                Check(name, footprint.BlockerAt(new Vec2(8, 19)) != null, "footprint contains the wall at (8, 19)");
                Check(name, footprint.BlockerAt(new Vec2(10, 30)) != null, "footprint contains the pond at (10, 30)");
                Check(name, footprint.BlockerAt(new Vec2(18, 19)) == null, "footprint leaves the gap at (18, 19) open");
                Check(name, footprint.BlockerAt(new Vec2(6, 6)) == null, "footprint leaves the spawn at (6, 6) open");
            }
            string blocked = null;
            int unitChecks = 0;
            Action afterStep = () =>
            {
                if (wallBand) wallCrossed |= InWall(sim.Player.pos);
                foreach (var u in sim.Units)
                {
                    if (!u.alive || u.kind == "turret" || u.kind == "structure") continue;
                    unitChecks++;
                    var b = footprint.BlockerAt(u.pos);
                    if (b != null && blocked == null) blocked = u.name + " stood inside " + b + " at " + u.pos + " (t=" + F(sim.Time) + " s)";
                }
            };

            foreach (var op in sc.GetProperty("ops").EnumerateArray())
            {
                if (op.TryGetProperty("move", out var mv))
                {
                    string r = sim.Move(mv[0].GetDouble(), mv[1].GetDouble()) ?? "";
                    Check(name, r == results[resultIndex], "move result '" + r + "' vs TS '" + results[resultIndex] + "'");
                    resultIndex++;
                }
                else if (op.TryGetProperty("attack", out var at))
                {
                    string kind = at.GetString();
                    var target = Nearest(PlayerPos(sim), sim.Units.Where(u => u.alive && u.kind == kind).Select(u => new KeyValuePair<string, Vec2>(u.id, u.pos)));
                    string r = target == null ? "no target" : (sim.Attack(target) ?? "");
                    Check(name, r == results[resultIndex], "attack result '" + r + "' vs TS '" + results[resultIndex] + "'");
                    resultIndex++;
                }
                else if (op.TryGetProperty("interact", out var it))
                {
                    string type = it.GetString();
                    var target = Nearest(PlayerPos(sim), manifest.entities.Where(e => e.typeId == type).Select(e => new KeyValuePair<string, Vec2>(e.id, Coords.FromEngine(e.position, manifest.mapHeight))));
                    string r = target == null ? "no target" : (sim.Interact(target) ?? "");
                    Check(name, r == results[resultIndex], "interact result '" + r + "' vs TS '" + results[resultIndex] + "'");
                    resultIndex++;
                }
                else if (op.TryGetProperty("buy", out var buy))
                {
                    var v = Nearest(PlayerPos(sim), manifest.entities.Where(e => e.typeId == "vendor").Select(e => new KeyValuePair<string, Vec2>(e.id, Coords.FromEngine(e.position, manifest.mapHeight))));
                    var item = manifest.items.FirstOrDefault(i => i.name == buy.GetString());
                    string r = v == null || item == null ? "no target" : (sim.Buy(v, item.id) ?? "");
                    Check(name, r == results[resultIndex], "buy result '" + r + "' vs TS '" + results[resultIndex] + "'");
                    resultIndex++;
                }
                else if (op.TryGetProperty("baseMaxHp", out var bh)) sim.SetBaseMaxHp(sim.Player, bh.GetDouble());
                else if (op.TryGetProperty("buyFor", out var bf))
                {
                    var v = Nearest(PlayerPos(sim), manifest.entities.Where(e => e.typeId == "vendor").Select(e => new KeyValuePair<string, Vec2>(e.id, Coords.FromEngine(e.position, manifest.mapHeight))));
                    var item = manifest.items.FirstOrDefault(i => i.name == bf.GetString());
                    string r = v == null || item == null ? "no target" : (sim.BuyFor(sim.Player, v, item.id) ?? "");
                    Check(name, r == results[resultIndex], "buyFor result '" + r + "' vs TS '" + results[resultIndex] + "'");
                    resultIndex++;
                }
                else if (op.TryGetProperty("use", out var use))
                {
                    var item = manifest.items.FirstOrDefault(i => i.name == use.GetString());
                    string r = item == null ? "no target" : (sim.Use(item.id) ?? "");
                    Check(name, r == results[resultIndex], "use result '" + r + "' vs TS '" + results[resultIndex] + "'");
                    resultIndex++;
                }
                else if (op.TryGetProperty("run", out var run))
                {
                    int n = (int)Math.Floor(run.GetDouble() / 0.05 + 0.5);
                    for (int i = 0; i < n; i++)
                    {
                        sim.Step();
                        afterStep();
                    }
                }
                else if (op.TryGetProperty("steps", out var steps))
                {
                    for (int i = 0; i < steps.GetInt32(); i++)
                    {
                        sim.Step();
                        afterStep();
                    }
                }
                else if (op.TryGetProperty("snap", out _))
                {
                    CompareSnapshot(name + "#" + snapIndex, sim, snaps[snapIndex]);
                    snapIndex++;
                }
            }
            CompareLog(name, sim, expected.GetProperty("log"));
            if (expected.TryGetProperty("brushTrees", out var treesEl))
            {
                var want = treesEl.EnumerateArray().ToList();
                var got = BrushTrees.Place(manifest);
                Check(name, got.Count == want.Count, "brush trees " + got.Count + " vs TS " + want.Count);
                int bad = 0;
                for (int i = 0; i < Math.Min(got.Count, want.Count); i++)
                {
                    var w = want[i];
                    if (got[i].zoneId != w.GetProperty("zoneId").GetString() || Math.Abs(got[i].x - w.GetProperty("x").GetDouble()) > 1e-9
                        || Math.Abs(got[i].z - w.GetProperty("z").GetDouble()) > 1e-9 || Math.Abs(got[i].scale - w.GetProperty("scale").GetDouble()) > 1e-9) bad++;
                }
                Check(name, bad == 0, bad + " brush trees differ from TS");
            }
            Check(name, blocked == null, "no unit ever stood inside a wall or water (" + unitChecks + " unit positions checked, " + footprint.TriangleCount + " blocked triangles): " + blocked);

            // Behavioural checks that hold independently of the reference trace.
            if (sc.TryGetProperty("checks", out var c))
            {
                if (c.TryGetProperty("playerNear", out var pn))
                {
                    var target = new Vec2(pn[0].GetDouble(), pn[1].GetDouble());
                    double d = Vec2.Distance(sim.Player.pos, target);
                    Check(name, d < pn[2].GetDouble(), "player ends within " + F(pn[2].GetDouble()) + " m of " + target + " (was " + F(d) + " m away)");
                }
                if (wallBand) Check(name, !wallCrossed, "the player never walked through the wall");
                if (c.TryGetProperty("minMinions", out var mm))
                {
                    int alive = sim.Units.Count(u => u.kind == "minion" && u.alive);
                    Check(name, sim.Units.Count(u => u.kind == "minion") >= mm[0].GetInt32(), "at least " + mm[0].GetInt32() + " minions spawned");
                    Check(name, sim.Log.Any(e => e.kind == "death" && sim.Unit(e.subjectId) != null && sim.Unit(e.subjectId).kind == "minion") || alive >= mm[1].GetInt32(), "minions fought or kept walking");
                    Check(name, sim.Units.Any(u => u.kind == "minion" && u.team == "blue" && u.pos.x > 12), "blue minions advanced along their lane");
                }
                if (c.TryGetProperty("monsterDied", out _))
                {
                    Check(name, sim.Log.Any(e => e.kind == "death" && sim.Unit(e.subjectId) != null && sim.Unit(e.subjectId).kind == "monster"), "a monster died");
                    Check(name, sim.Log.Any(e => e.kind == "rule"), "world rules fired");
                    Check(name, sim.Player.gold > 0, "the player earned gold (" + F(sim.Player.gold) + ")");
                }
            }
            Console.WriteLine(name + ": " + snapIndex + " snapshots, " + sim.Log.Count + " events, t=" + F(sim.Time) + " s");
        }
    }

    static bool InWall(Vec2 p)
    {
        return p.y > 17.5 && p.y < 20.5 && (p.x < 17 || p.x > 19);
    }

    static string Nearest(Vec2 from, IEnumerable<KeyValuePair<string, Vec2>> candidates)
    {
        string best = null;
        double bd = double.PositiveInfinity;
        foreach (var c in candidates)
        {
            double d = Vec2.Distance(from, c.Value);
            if (d < bd - 1e-9)
            {
                bd = d;
                best = c.Key;
            }
        }
        return best;
    }

    static double R3(double v)
    {
        return Math.Round(v * 1000, MidpointRounding.AwayFromZero) / 1000;
    }

    static void CompareSnapshot(string scope, Simulation sim, JsonElement snap)
    {
        Check(scope, Math.Abs(R3(sim.Time) - snap.GetProperty("t").GetDouble()) < 1e-6, "time " + F(sim.Time) + " vs " + F(snap.GetProperty("t").GetDouble()));
        Check(scope, (sim.Ended == null ? "" : sim.Ended.winner) == snap.GetProperty("ended").GetString(), "match end state");
        var units = snap.GetProperty("units").EnumerateArray().ToList();
        Check(scope, sim.Units.Count == units.Count, "unit count " + sim.Units.Count + " vs TS " + units.Count);
        int n = Math.Min(sim.Units.Count, units.Count);
        for (int i = 0; i < n; i++)
        {
            var u = sim.Units[i];
            var e = units[i];
            string who = scope + " " + e.GetProperty("id").GetString() + " (" + e.GetProperty("name").GetString() + ")";
            Check(who, u.id == e.GetProperty("id").GetString(), "id " + u.id);
            Check(who, u.kind == e.GetProperty("kind").GetString(), "kind " + u.kind);
            Check(who, u.team == e.GetProperty("team").GetString(), "team " + u.team);
            Check(who, u.alive == e.GetProperty("alive").GetBoolean(), "alive " + u.alive);
            Check(who, u.state == e.GetProperty("state").GetString(), "state " + u.state + " vs TS " + e.GetProperty("state").GetString());
            double dx = u.pos.x - e.GetProperty("x").GetDouble(), dy = u.pos.y - e.GetProperty("y").GetDouble();
            Check(who, Math.Sqrt(dx * dx + dy * dy) < 0.02, "position " + u.pos + " vs TS (" + F(e.GetProperty("x").GetDouble()) + ", " + F(e.GetProperty("y").GetDouble()) + ")");
            Check(who, Math.Abs(u.hp - e.GetProperty("hp").GetDouble()) < 0.02, "hp " + F(u.hp) + " vs TS " + F(e.GetProperty("hp").GetDouble()));
            Check(who, Math.Abs(u.gold - e.GetProperty("gold").GetDouble()) < 0.02, "gold " + F(u.gold) + " vs TS " + F(e.GetProperty("gold").GetDouble()));
            Check(who, Math.Abs(u.xp - e.GetProperty("xp").GetDouble()) < 0.02, "xp " + F(u.xp) + " vs TS " + F(e.GetProperty("xp").GetDouble()));
            Check(who, u.inventory.Count == e.GetProperty("items").GetInt32(), "items " + u.inventory.Count);
            Check(who, Math.Abs(u.maxHp - e.GetProperty("maxHp").GetDouble()) < 0.02, "maxHp " + F(u.maxHp) + " vs TS " + F(e.GetProperty("maxHp").GetDouble()));
            Check(who, string.Join(",", u.equipped) == e.GetProperty("equipped").GetString(), "equipped " + string.Join(",", u.equipped) + " vs TS " + e.GetProperty("equipped").GetString());
            Check(who, Math.Abs(u.shield - e.GetProperty("shield").GetDouble()) < 0.02, "shield " + F(u.shield) + " vs TS " + F(e.GetProperty("shield").GetDouble()));
        }
        Check(scope, sim.Log.Count == snap.GetProperty("log").GetInt32(), "event count " + sim.Log.Count + " vs TS " + snap.GetProperty("log").GetInt32());
    }

    static void CompareLog(string scope, Simulation sim, JsonElement log)
    {
        var expected = log.EnumerateArray().ToList();
        int n = Math.Min(expected.Count, sim.Log.Count);
        for (int i = 0; i < n; i++)
        {
            var a = sim.Log[i];
            var e = expected[i];
            bool same = a.kind == e.GetProperty("kind").GetString()
                && a.text == e.GetProperty("text").GetString()
                && (a.subjectId ?? "") == e.GetProperty("subjectId").GetString()
                && (a.otherId ?? "") == e.GetProperty("otherId").GetString()
                && (a.ruleId ?? "") == e.GetProperty("ruleId").GetString()
                && Math.Abs(R3(a.t) - e.GetProperty("t").GetDouble()) < 1e-6;
            Check(scope + " log[" + i + "]", same, "C# [" + F(a.t) + " " + a.kind + "] " + a.text + "  |  TS [" + F(e.GetProperty("t").GetDouble()) + " " + e.GetProperty("kind").GetString() + "] " + e.GetProperty("text").GetString());
            if (!same) return; // later entries would only repeat the first divergence
        }
        Check(scope, expected.Count == sim.Log.Count, "log length " + sim.Log.Count + " vs TS " + expected.Count);
    }
}
