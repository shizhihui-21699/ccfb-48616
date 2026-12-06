import { seedBars, seedCues, scheduleCue, DEFAULT_SETTINGS, depthEnvelopeOverlap } from '@flycue/shared';

const bars = seedBars();
const cues = seedCues();
const q2 = cues.find((c) => c.cueNo === 'Q2')!;
const b2 = bars.find((b) => b.id === 2)!;
const b3 = bars.find((b) => b.id === 3)!;

console.log('depth overlap 2/3:', depthEnvelopeOverlap(b2, b3));
const r2 = scheduleCue(q2, bars, DEFAULT_SETTINGS);
console.log('Q2 blocked:', r2.blocked);
for (const m of r2.moves) {
  console.log(`bar ${m.barId} dir=${m.direction} wave=${m.wave} ${m.startSec}-${m.endSec}s`);
}
for (const i of r2.issues) console.log(' issue:', i.kind, i.level, i.message.slice(0, 60));

const q3 = cues.find((c) => c.cueNo === 'Q3')!;
const r3 = scheduleCue(q3, bars, DEFAULT_SETTINGS);
console.log('\nQ3 blocked:', r3.blocked);
for (const m of r3.moves) {
  console.log(`bar ${m.barId} dir=${m.direction} p=${m.priority} wave=${m.wave}`);
}
for (const i of r3.issues) console.log(' issue:', i.kind, i.level, i.message.slice(0, 70));

const q5 = cues.find((c) => c.cueNo === 'Q5')!;
// 模拟 Q2/Q3 执行后的状态:3# 已归位栅顶,12# 已归位;Q4 卸景后 26# 失衡
b3.currentPosition = 0;
const b12 = bars.find((b) => b.id === 12)!;
b12.currentPosition = 0;
const b26 = bars.find((b) => b.id === 26)!;
b26.removedItemIds = ['it-palace-26'];
b26.overrideActive = true;
const r5 = scheduleCue(q5, bars, DEFAULT_SETTINGS);
console.log('\nQ5 blocked (after override):', r5.blocked);
for (const i of r5.issues) console.log(' issue:', i.kind, i.level, i.message.slice(0, 80));
