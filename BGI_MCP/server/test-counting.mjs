// test-logic.mjs 的一部分：采集时背包里有几阶没看到，是本来没有，还是没认出来。假 ask 跑完整的 gather 流程。也能单独跑：node test-counting.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createScripts } from "./scripts.mjs";

const tmp = mkdtempSync(join(tmpdir(), "bgi-mcp-count-"));
let n = 0;
/**
 * @param {object} bag 背包里原有的 @param {string[]} unseen 开跑之前没认出来的 @param {number} misses 头几次数背包认不出来
 * @param {[number, object][]} routes 每条路线有几处战斗、采到什么，都不标数量，按顺序跑
 */
async function gather(material, amount, { bag = {}, unseen = [], misses = Infinity, routes, folder }) {
  const root = join(tmp, `bgi${++n}`), own = { ...bag }, dir = join(...folder), ran = [];
  const names = routes.map((_, i) => join(dir, `${i + 1}.json`));
  names.forEach((name, i) => {
    const file = join(root, "User", "AutoPathing", name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ info: {}, positions: Array.from({ length: routes[i][0] }, (_, k) => ({ x: i * 100_000 + k * 200, y: 0, action: "fight" })) }));
  });
  let run = null, counts = 0;
  const ask = async (operation, data) => {
    if (operation === "status") return { processId: 1, run: run && { ...run, running: false } };
    run = { id: (run?.id ?? 0) + 1, kind: operation };
    if (operation === "inventory.count") {
      const hidden = ran.length || counts++ >= misses ? [] : unseen;
      run.items = data.names.map((name) => (own[name] > 0 && !hidden.includes(name) ? { name, count: own[name], status: "counted" } : { name, status: "not_found" }));
    } else {
      run.results = data.routes.map((name) => ({ name, status: "succeeded" }));
      for (const name of data.routes) { ran.push(name); for (const [item, got] of Object.entries(routes[names.indexOf(name)][1])) own[item] = (own[item] ?? 0) + got; }
    }
    return { id: run.id };
  };
  const scripts = createScripts(root, { ask, gameProcess: async () => "YuanShen" });
  await scripts.startGather({ material, amount });
  const r = await scripts.status({ waitSeconds: 40 });
  return [r.state, ran.length, r.gained, /重新推算/.test(r.notes?.join())];
}

try {
  const LOW = "史莱姆凝液", MID = "史莱姆原浆", TOP = "史莱姆清", folder = ["敌人与魔物", "史莱姆"], drops = [[30, { [LOW]: 50 }], [28, { [LOW]: 55 }]];
  const all = await Promise.all([
    // 本来就没有：不能把别的阶原有的、这一条掉的当成“开始时没认出来”，不然够了还要再跑一条好几分钟的
    gather(LOW, 20, { bag: { [LOW]: 400, [MID]: 100 }, routes: drops, folder }),
    gather("史莱姆", 50, { routes: [[36, { [LOW]: 50, [MID]: 10 }], [28, { [LOW]: 40 }]], folder }),
    gather("蒲公英籽", 100, { routes: Array(4).fill([0, { 蒲公英籽: 60 }]), folder: ["地方特产", "蒙德", "蒲公英籽"] }),
    // 真的没认出来：只补那一阶原有的，别的阶采到多少照算
    gather("史莱姆", 50, { bag: { [LOW]: 400, [MID]: 100, [TOP]: 100 }, unseen: [TOP], routes: [[36, { [LOW]: 50, [MID]: 10, [TOP]: 3 }], [28, { [LOW]: 40 }]], folder }),
    // 只有低阶漏看了一次：战斗多的路线本来就可能掉这么多，事后分不出来，开始时就要再数一次
    gather(LOW, 100, { bag: { [LOW]: 150, [MID]: 5 }, unseen: [LOW], misses: 1, routes: Array(3).fill([36, { [LOW]: 50 }]), folder }),
    gather("蒲公英籽", 50, { bag: { 蒲公英籽: 300 }, unseen: ["蒲公英籽"], routes: Array(2).fill([0, { 蒲公英籽: 60 }]), folder: ["地方特产", "蒙德", "蒲公英籽"] }),
  ]);
  assert.deepEqual(all, [["done", 1, 55, false], ["done", 1, 60, false], ["done", 2, 120, false], ["done", 1, 60, true], ["done", 2, 100, false], ["done", 2, 60, true]]);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
