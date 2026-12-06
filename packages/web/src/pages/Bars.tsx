import { useMemo, useState } from 'react';
import type { Bar, HungItem, ItemType, StageSettings } from '@flycue/shared';
import { currentLoad, evaluateBalance, fullLoad, itemLabel } from '@flycue/shared';
import { useAppState } from '../state';
import { api } from '../api';
import { Badge, Modal, useToast } from '../components/ui';

const TYPE_OPTIONS: ItemType[] = ['scenery', 'light', 'curtain', 'prop'];

function SafetyBadge({ bar, settings }: { bar: Bar; settings: StageSettings }) {
  const bal = evaluateBalance(bar, settings);
  if (bal.state === 'overloaded') return <Badge level="block">过载 {currentLoad(bar)}kg</Badge>;
  if (bal.state === 'unbalanced') {
    if (bar.counterweightRectified) return <Badge level="ok">已整改</Badge>;
    if (bar.overrideActive) return <Badge level="purple">双人确认中</Badge>;
    return <Badge level="warn">失衡锁止 {bal.delta > 0 ? '+' : ''}{bal.delta}kg</Badge>;
  }
  return <Badge level="ok">正常</Badge>;
}

export default function Bars() {
  const { state } = useAppState();
  const toast = useToast();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | 'problem' | 'loaded'>('all');
  const [settingsDraft, setSettingsDraft] = useState<StageSettings | null>(null);

  const selected = state?.bars.find((b) => b.id === selectedId) ?? null;

  const filtered = useMemo(() => {
    if (!state) return [];
    return state.bars.filter((b) => {
      if (filter === 'loaded') return b.items.length > 0;
      if (filter === 'problem') return evaluateBalance(b, state.settings).state !== 'ok';
      return true;
    });
  }, [state, filter]);

  if (!state) return null;

  const guardBusy = () => {
    const s = state.runtime.status;
    return s === 'running' || s === 'paused' || s === 'armed';
  };

  return (
    <div>
      <div className="panel">
        <div className="toolbar">
          <h3 style={{ margin: 0 }}>吊杆台账({state.bars.length} 根)</h3>
          <div className="spacer" />
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            style={{ width: 150 }}
          >
            <option value="all">全部吊杆</option>
            <option value="loaded">仅已挂片</option>
            <option value="problem">仅配重异常</option>
          </select>
          <button
            onClick={() => setSettingsDraft({ ...state.settings })}
          >
            全局约束参数
          </button>
        </div>

        <div className="scroll-area" style={{ marginTop: 12, maxHeight: '62vh' }}>
          <table>
            <thead>
              <tr>
                <th>编号</th>
                <th>进深位置</th>
                <th>挂片</th>
                <th>挂重/满载</th>
                <th>额定/电机</th>
                <th>当前位置</th>
                <th>安全状态</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((bar) => (
                <tr key={bar.id}>
                  <td className="mono">{bar.name}</td>
                  <td className="mono">{bar.stagePosition.toFixed(2)} m</td>
                  <td>
                    {bar.items.length === 0 ? (
                      <span className="faint">空杆</span>
                    ) : (
                      bar.items.map((it) => (
                        <div key={it.id} style={{ fontSize: 12.5 }}>
                          {bar.removedItemIds.includes(it.id) ? (
                            <span className="faint">
                              <s>{itemLabel(it)}</s> (已卸)
                            </span>
                          ) : (
                            `${itemLabel(it)} · ${it.weight}kg`
                          )}
                        </div>
                      ))
                    )}
                  </td>
                  <td className="mono">
                    {currentLoad(bar)} / {fullLoad(bar)} kg
                  </td>
                  <td className="mono">
                    {bar.ratedLoad}kg · {bar.motorPower}kW
                  </td>
                  <td className="mono">{bar.currentPosition.toFixed(1)} m</td>
                  <td><SafetyBadge bar={bar} settings={state.settings} /></td>
                  <td>
                    <button className="small" onClick={() => setSelectedId(bar.id)}>
                      详情/录入
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <BarDetail
          bar={selected}
          settings={state.settings}
          busy={guardBusy()}
          onClose={() => setSelectedId(null)}
          onError={(m) => toast(m, 'error')}
          onOk={(m) => toast(m, 'ok')}
        />
      )}

      {settingsDraft && (
        <SettingsModal
          draft={settingsDraft}
          onChange={setSettingsDraft}
          onClose={() => setSettingsDraft(null)}
          onSaved={() => {
            setSettingsDraft(null);
            toast('约束参数已更新', 'ok');
          }}
          onError={(m) => toast(m, 'error')}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function BarDetail({
  bar,
  settings,
  busy,
  onClose,
  onError,
  onOk,
}: {
  bar: Bar;
  settings: StageSettings;
  busy: boolean;
  onClose: () => void;
  onError: (m: string) => void;
  onOk: (m: string) => void;
}) {
  const bal = evaluateBalance(bar, settings);
  const [form, setForm] = useState({
    name: bar.name,
    ratedLoad: bar.ratedLoad,
    motorPower: bar.motorPower,
    speed: bar.speed,
    travel: bar.travel,
    stagePosition: bar.stagePosition,
  });
  const [newItem, setNewItem] = useState({
    name: '',
    type: 'scenery' as ItemType,
    weight: 50,
    depthNear: 4,
    depthFar: 5,
    lowestPoint: 8,
  });
  const [signoff, setSignoff] = useState('');
  const [a, setA] = useState('');
  const [b, setB] = useState('');

  const saveBar = async () => {
    try {
      await api.updateBar(bar.id, form);
      onOk('吊杆参数已保存');
    } catch (e) {
      onError((e as Error).message);
    }
  };

  const addItem = async () => {
    if (!newItem.name.trim()) return onError('请填写物件名称');
    try {
      await api.addItem(bar.id, newItem);
      setNewItem({ ...newItem, name: '' });
      onOk('挂片已录入,满载配重基准已同步');
    } catch (e) {
      onError((e as Error).message);
    }
  };

  return (
    <Modal title={`吊杆详情 — ${bar.name}`} onClose={onClose} wide>
      {busy && (
        <div className="issue warn">演出进行中,挂片与杆参数已锁定;配重安全操作仍可执行。</div>
      )}

      <div className="grid cols-2">
        <div>
          <h4>电机与机械参数</h4>
          <div className="form-row two">
            <div>
              <label>名称</label>
              <input
                disabled={busy}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label>进深位置(m)</label>
              <input
                type="number"
                disabled={busy}
                value={form.stagePosition}
                onChange={(e) => setForm({ ...form, stagePosition: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="form-row two">
            <div>
              <label>额定载荷(kg)</label>
              <input
                type="number"
                disabled={busy}
                value={form.ratedLoad}
                onChange={(e) => setForm({ ...form, ratedLoad: Number(e.target.value) })}
              />
            </div>
            <div>
              <label>电机功率(kW)</label>
              <input
                type="number"
                disabled={busy}
                value={form.motorPower}
                onChange={(e) => setForm({ ...form, motorPower: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="form-row two">
            <div>
              <label>升降速度(m/s)</label>
              <input
                type="number"
                step="0.05"
                disabled={busy}
                value={form.speed}
                onChange={(e) => setForm({ ...form, speed: Number(e.target.value) })}
              />
            </div>
            <div>
              <label>最大行程(m)</label>
              <input
                type="number"
                disabled={busy}
                value={form.travel}
                onChange={(e) => setForm({ ...form, travel: Number(e.target.value) })}
              />
            </div>
          </div>
          <button className="primary" disabled={busy} onClick={saveBar}>
            保存杆参数
          </button>

          <h4 style={{ marginTop: 20 }}>配重安全</h4>
          <div className="issue block">
            <div style={{ marginBottom: 6 }}>
              装台配重基准:<b className="mono">{bar.counterweightBaseline} kg</b>(按满载配置) ·
              当前挂重:<b className="mono">{currentLoad(bar)} kg</b>
            </div>
            <div>{bal.message}</div>
          </div>

          <div className="form-row">
            <label>配重整改签名(舞美/配重班组确认已重新调配重)</label>
            <div className="toolbar">
              <input
                placeholder="整改确认人姓名"
                value={signoff}
                onChange={(e) => setSignoff(e.target.value)}
              />
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await api.rectify(bar.id, signoff);
                    setSignoff('');
                    onOk('整改签名已记录,锁止解除');
                  } catch (e) {
                    onError((e as Error).message);
                  }
                }}
              >
                签名整改
              </button>
            </div>
          </div>
          <div className="form-row">
            <label>双人强制确认(仅限失衡;过载永远不可豁免)</label>
            <div className="toolbar">
              <input placeholder="确认人 A" value={a} onChange={(e) => setA(e.target.value)} />
              <input placeholder="确认人 B" value={b} onChange={(e) => setB(e.target.value)} />
              <button
                className="danger"
                onClick={async () => {
                  try {
                    await api.override(bar.id, a, b);
                    setA('');
                    setB('');
                    onOk('双人确认已留痕,该杆本提示可动作');
                  } catch (e) {
                    onError((e as Error).message);
                  }
                }}
              >
                强制放行
              </button>
              {(bar.overrideActive || bar.counterweightRectified) && (
                <button
                  onClick={async () => {
                    try {
                      await api.clearSafety(bar.id);
                      onOk('安全标记已清除');
                    } catch (e) {
                      onError((e as Error).message);
                    }
                  }}
                >
                  清除标记
                </button>
              )}
            </div>
          </div>
        </div>

        <div>
          <h4>挂片清单({bar.items.length})</h4>
          <div className="scroll-area" style={{ maxHeight: 260 }}>
            <table>
              <thead>
                <tr><th>物件</th><th>重量</th><th>纵深(m)</th><th>下垂(m)</th><th></th></tr>
              </thead>
              <tbody>
                {bar.items.map((it) => (
                  <tr key={it.id}>
                    <td>{itemLabel(it)}</td>
                    <td className="mono">{it.weight}</td>
                    <td className="mono">
                      {Math.min(it.depthNear, it.depthFar)}–{Math.max(it.depthNear, it.depthFar)}
                    </td>
                    <td className="mono">{it.lowestPoint}</td>
                    <td>
                      <button
                        className="small danger"
                        disabled={busy}
                        onClick={async () => {
                          try {
                            await api.removeItem(bar.id, it.id);
                            onOk('挂片已移除');
                          } catch (e) {
                            onError((e as Error).message);
                          }
                        }}
                      >
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
                {bar.items.length === 0 && (
                  <tr><td colSpan={5} className="faint">暂无挂片</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <h4 style={{ marginTop: 18 }}>录入新挂片</h4>
          <div className="form-row two">
            <div>
              <label>名称</label>
              <input value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} />
            </div>
            <div>
              <label>类型</label>
              <select
                value={newItem.type}
                onChange={(e) => setNewItem({ ...newItem, type: e.target.value as ItemType })}
              >
                {TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {({ scenery: '景片', light: '灯具', curtain: '幕布', prop: '道具' } as Record<ItemType, string>)[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-row two">
            <div>
              <label>单件重量(kg)</label>
              <input
                type="number"
                value={newItem.weight}
                onChange={(e) => setNewItem({ ...newItem, weight: Number(e.target.value) })}
              />
            </div>
            <div>
              <label>最低下垂点(m)</label>
              <input
                type="number"
                value={newItem.lowestPoint}
                onChange={(e) => setNewItem({ ...newItem, lowestPoint: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="form-row two">
            <div>
              <label>纵深近端(m)</label>
              <input
                type="number"
                step="0.1"
                value={newItem.depthNear}
                onChange={(e) => setNewItem({ ...newItem, depthNear: Number(e.target.value) })}
              />
            </div>
            <div>
              <label>纵深远端(m)</label>
              <input
                type="number"
                step="0.1"
                value={newItem.depthFar}
                onChange={(e) => setNewItem({ ...newItem, depthFar: Number(e.target.value) })}
              />
            </div>
          </div>
          <button className="primary" disabled={busy} onClick={addItem}>
            录入挂片
          </button>
        </div>
      </div>
    </Modal>
  );
}

function SettingsModal({
  draft,
  onChange,
  onClose,
  onSaved,
  onError,
}: {
  draft: StageSettings;
  onChange: (s: StageSettings) => void;
  onClose: () => void;
  onSaved: () => void;
  onError: (m: string) => void;
}) {
  const fields: { key: keyof StageSettings; label: string; step?: number }[] = [
    { key: 'powerLimitKw', label: '单提示电机总功率上限(kW)' },
    { key: 'balanceToleranceKg', label: '配重失衡容差(kg)' },
    { key: 'waveGapSec', label: '波次安全间隔(s)', step: 0.5 },
    { key: 'parkEpsilon', label: '端位判定容差(m)', step: 0.1 },
  ];
  return (
    <Modal title="全局约束参数" onClose={onClose}>
      {fields.map((f) => (
        <div className="form-row" key={f.key}>
          <label>{f.label}</label>
          <input
            type="number"
            step={f.step ?? 1}
            value={draft[f.key] as number}
            onChange={(e) => onChange({ ...draft, [f.key]: Number(e.target.value) })}
          />
        </div>
      ))}
      <div className="toolbar">
        <button
          className="primary"
          onClick={async () => {
            try {
              await api.updateSettings(draft);
              onSaved();
            } catch (e) {
              onError((e as Error).message);
            }
          }}
        >
          保存参数
        </button>
        <button className="ghost" onClick={onClose}>取消</button>
      </div>
    </Modal>
  );
}
