// ---------------------------------------------------------------------------
// 首启种子数据:30 根吊杆 + 一台示范演出
// 演示覆盖:纵深重叠串行、同向同波、中途卸景失衡、静止杆占位、功率装箱、超时裁剪
// ---------------------------------------------------------------------------
import { fullLoad } from './rules.js';
export const DEFAULT_SETTINGS = {
    barCount: 30,
    powerLimitKw: 22,
    balanceToleranceKg: 30,
    waveGapSec: 3,
    parkEpsilon: 0.3,
};
let itemSeq = 0;
function item(name, type, weight, depthNear, depthFar, lowestPoint, fixedId) {
    itemSeq += 1;
    return { id: fixedId ?? `it-${itemSeq}`, name, type, weight, depthNear, depthFar, lowestPoint };
}
function makeBars() {
    const bars = [];
    for (let id = 1; id <= 30; id++) {
        bars.push({
            id,
            name: `${id.toString().padStart(2, '0')}# 吊杆`,
            stagePosition: 2 + id * 0.45,
            ratedLoad: 500,
            motorPower: 4,
            speed: 0.5,
            travel: 14,
            items: [],
            counterweightBaseline: 0,
            counterweightRectified: false,
            overrideActive: false,
            removedItemIds: [],
            currentPosition: 0,
            moving: false,
        });
    }
    // 主景杆(额定载荷/功率更高,模拟景片大杆)
    for (const id of [1, 5, 9, 14, 20, 26]) {
        const b = bars[id - 1];
        b.ratedLoad = 800;
        b.motorPower = 7.5;
        b.speed = 0.4;
    }
    // ---- 挂片录入 -------------------------------------------------------
    const b = (id) => bars[id - 1];
    b(1).items = [
        item('序幕檐幕', 'curtain', 120, 3.0, 4.2, 6),
        item('顶光排灯一组', 'light', 90, 3.2, 4.0, 5),
    ];
    b(2).items = [
        // 与 3# 纵深重叠:演示交错升降挂碰
        item('山林画景 A', 'scenery', 260, 4.0, 5.6, 12),
    ];
    b(3).items = [
        item('山林画景 B(重叠)', 'scenery', 240, 4.6, 6.0, 12.5),
        item('电脑灯两台', 'light', 70, 4.8, 5.4, 9),
    ];
    b(5).items = [
        item('王宫厅堂大景', 'scenery', 480, 5.0, 7.2, 13.5),
        item('面光补充灯', 'light', 60, 5.2, 6.4, 8),
    ];
    b(6).items = [
        // 与 5# 纵深重叠
        item('厅堂侧片', 'scenery', 200, 6.2, 7.6, 11),
    ];
    b(9).items = [
        item('星空黑底幕', 'curtain', 150, 3.5, 9.0, 14),
    ];
    b(10).items = [
        // 与 9# 重叠,同向演示
        item('月亮灯架', 'light', 110, 4.0, 8.0, 10),
    ];
    b(12).items = [
        item('宴会吊灯组', 'light', 180, 5.5, 7.0, 9.5),
    ];
    b(14).items = [
        item('森林硬景片', 'scenery', 420, 4.2, 6.8, 13),
    ];
    b(15).items = [
        // 与 14# 重叠
        item('灌木丛软景', 'scenery', 170, 5.8, 7.4, 11.5),
    ];
    b(20).items = [
        item('终场大幕', 'curtain', 200, 3.0, 4.5, 7),
        item('追光支架', 'light', 80, 3.4, 4.2, 6),
    ];
    b(26).items = [
        // 演示中途卸景:Q4 卸掉宫殿片后配重失衡
        item('可卸宫殿片', 'scenery', 350, 5.0, 6.6, 13, 'it-palace-26'),
        item('地排灯', 'light', 60, 5.2, 6.0, 8),
    ];
    // 配重基准 = 装台满载
    for (const bar of bars) {
        bar.counterweightBaseline = fullLoad(bar);
    }
    // 初始位置:有挂片的杆大多收在栅顶(0),部分预置在半空(演示静止杆占位)
    b(12).currentPosition = 6.5; // 宴会吊灯组悬在半空
    b(6).currentPosition = 4;
    return bars;
}
export function seedBars() {
    return makeBars();
}
export function seedCues() {
    return [
        {
            id: 'cue-1',
            cueNo: 'Q1',
            name: '序幕:檐幕进场',
            musicDurationSec: 40,
            note: '开场灯光转暗,檐幕与顶光一同下降',
            moves: [
                { barId: 1, target: 6, priority: 0 },
                { barId: 20, target: 7, priority: 1 },
            ],
        },
        {
            id: 'cue-2',
            cueNo: 'Q2',
            name: '山林场景:重叠杆交错(串行演示)',
            musicDurationSec: 45,
            note: '2# 与 3# 景片纵深重叠,系统自动拆分波次防止挂碰',
            moves: [
                { barId: 2, target: 12, priority: 0 },
                { barId: 3, target: 12.5, priority: 0 },
                { barId: 5, target: 8, priority: 1 },
            ],
        },
        {
            id: 'cue-3',
            cueNo: 'Q3',
            name: '王宫切换:大景与侧片同向 + 静止杆让位',
            musicDurationSec: 60,
            note: '先收回悬空的 12# 吊灯组,再降王宫景;5#/6# 同向同波',
            moves: [
                { barId: 12, target: 0, priority: 1 },
                { barId: 5, target: 13.5, priority: 0 },
                { barId: 6, target: 11, priority: 0 },
                { barId: 9, target: 10, priority: 2 },
                { barId: 10, target: 9, priority: 2 },
            ],
        },
        {
            id: 'cue-4',
            cueNo: 'Q4',
            name: '中场:26# 卸景(随后配重失衡演示)',
            musicDurationSec: 30,
            note: '宫殿片降到位后人工卸除,26# 只剩地排灯,配重侧偏重',
            moves: [
                { barId: 26, target: 13, priority: 0, removeItemIds: ['it-palace-26'] },
            ],
        },
        {
            id: 'cue-5',
            cueNo: 'Q5',
            name: '森林场景:失衡锁止/强制确认演示',
            musicDurationSec: 50,
            note: '26# 卸景后试图升杆将被锁止;在配重管理签名整改或双人确认后放行',
            moves: [
                { barId: 14, target: 13, priority: 0 },
                { barId: 15, target: 11.5, priority: 1 },
                { barId: 26, target: 4, priority: 1 },
            ],
        },
        {
            id: 'cue-6',
            cueNo: 'Q6',
            name: '终场:音乐时长紧张(优先级裁剪演示)',
            musicDurationSec: 12,
            note: '12 秒内无法完成全部动作,系统自动延后 P2、再压 P1,保 P0',
            moves: [
                { barId: 20, target: 7, priority: 0 },
                { barId: 9, target: 14, priority: 1 },
                { barId: 10, target: 9, priority: 1 },
                { barId: 1, target: 0, priority: 2 },
                { barId: 12, target: 9, priority: 2 },
            ],
        },
    ];
}
