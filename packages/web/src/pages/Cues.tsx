import { useMemo, useState } from 'react';
import type { Cue, CueMove, MovePriority, ScheduledCue } from '@flycue/shared';
import { PRIORITY_LABEL } from '@flycue/shared';
import { useAppState } from '../state';
import { api } from '../api';
import { Badge, Modal, useToast } from '../components/ui';
import { ScheduleView } from '../components/ScheduleView';

function emptyCue(seq: number): Cue {
  return {
    id: `cue-new-${Date.now()}`,
    cueNo: `Q${seq}`,
    name: '',
    moves: [],
    musicDurationSec: 30,
    note: '',
  };
}

export default function Cues() {
  const { state } = useAppState();
  const toast = useToast();
  const [editing, setEditing] = useState<Cue | null>(null);
  const [snapshot, setSnapshot] = useState<ScheduledCue | null>(null);

  const barNameOf = useMemo(() => {
    const map = new Map(state?.bars.map((b) => [b.id, b.name]));
    return (id: number) => map.get(id) ?? `${id}#`;
  }, [state]);

  if (!state) return null;
  const busy = ['running', 'paused', 'armed'].includes(state.runtime.status);

  const openNew = () => {
    setEditing(emptyCue(state.cues.length + 1));
    setSnapshot(null);
  };
  const openEdit = (cue: Cue) => {
    setEditing(structuredClone(cue));
    setSnapshot(null);
  };

  const runSimulate = async (cue: Cue) => {
    try {
      setSnapshot(await api.simulate(cue));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const save = async (cue: Cue) => {
    try {
      if (state.cues.some((c) => c.id === cue.id)) {
        await api.updateCue(cue.id, cue);
        toast('提示已更新', 'ok');
      } else {
        await api.createCue(cue);
        toast('提示已创建', 'ok');
      }
      setEditing(null);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const remove = async (cue: Cue) => {
    if (!confirm(`确认删除提示 ${cue.cueNo}「${cue.name}」?`)) return;
    try {
      await api.deleteCue(cue.id);
      toast('提示已删除', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div>
      <div className="panel">
        <div className="toolbar">
          <h3 style={{ margin: 0 }}>换景提示单</h3>
          <div className="spacer" />
          {busy && <Badge level="warn">演出进行中,提示单已锁定</Badge>}
          <button className="primary" disabled={busy} onClick={openNew}>新建提示</button>
        </div>
        <div className="scroll-area" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>编号</th>
                <th>名称</th>
                <th>动作</th>
                <th>音乐时长</th>
                <th>备注</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.cues.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.cueNo}</td>
                  <td>{c.name}</td>
                  <td className="mono">{c.moves.length} 根杆</td>
                  <td className="mono">{c.musicDurationSec == null ? '不限' : `${c.musicDurationSec}s`}</td>
                  <td className="muted" style={{ maxWidth: 280 }}>{c.note}</td>
                  <td>
                    <div className="toolbar" style={{ gap: 6 }}>
                      <button className="small" onClick={() => openEdit(c)}>编辑/试排</button>
                      <button className="small danger" disabled={busy} onClick={() => remove(c)}>删除</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <CueEditor
          cue={editing}
          onChange={setEditing}
          snapshot={snapshot}
          onSimulate={() => runSimulate(editing)}
          onSave={() => save(editing)}
          onClose={() => setEditing(null)}
          barNameOf={barNameOf}
          busy={busy}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function CueEditor({
  cue,
  onChange,
  snapshot,
  onSimulate,
  onSave,
  onClose,
  barNameOf,
  busy,
}: {
  cue: Cue;
  onChange: (c: Cue) => void;
  snapshot: ScheduledCue | null;
  onSimulate: () => void;
  onSave: () => void;
  onClose: () => void;
  barNameOf: (id: number) => string;
  busy: boolean;
}) {
  const { state } = useAppState();
  const [barId, setBarId] = useState<number>(state!.bars[0]?.id ?? 1);
  const [target, setTarget] = useState(8);
  const [priority, setPriority] = useState<MovePriority>(1);
  const [removeItemId, setRemoveItemId] = useState('');

  const selectedBar = state!.bars.find((b) => b.id === barId);
  const usedIds = new Set(cue.moves.map((m) => m.barId));

  const addMove = () => {
    if (usedIds.has(barId)) return;
    const move: CueMove = {
      barId,
      target: Math.min(target, selectedBar?.travel ?? 14),
      priority,
      ...(removeItemId ? { removeItemIds: [removeItemId] } : {}),
    };
    onChange({ ...cue, moves: [...cue.moves, move] });
    setRemoveItemId('');
  };

  const setMove = (idx: number, patch: Partial<CueMove>) => {
    const moves = cue.moves.map((m, i) => (i === idx ? { ...m, ...patch } : m));
    onChange({ ...cue, moves });
  };
  const delMove = (idx: number) =>
    onChange({ ...cue, moves: cue.moves.filter((_, i) => i !== idx) });

  return (
    <Modal title={`提示编排 — ${cue.cueNo}`} onClose={onClose} wide>
      <div className="form-row two">
        <div>
          <label>提示编号</label>
          <input value={cue.cueNo} onChange={(e) => onChange({ ...cue, cueNo: e.target.value })} />
        </div>
        <div>
          <label>提示名称</label>
          <input value={cue.name} onChange={(e) => onChange({ ...cue, name: e.target.value })} />
        </div>
      </div>
      <div className="form-row two">
        <div>
          <label>音乐/换景时长(秒,留空表示不约束)</label>
          <input
            type="number"
            value={cue.musicDurationSec ?? ''}
            placeholder="不约束"
            onChange={(e) =>
              onChange({ ...cue, musicDurationSec: e.target.value === '' ? null : Number(e.target.value) })
            }
          />
        </div>
        <div>
          <label>备注</label>
          <input value={cue.note ?? ''} onChange={(e) => onChange({ ...cue, note: e.target.value })} />
        </div>
      </div>

      <h4>添加动作</h4>
      <div className="grid cols-4" style={{ marginBottom: 10 }}>
        <div>
          <label>吊杆</label>
          <select value={barId} onChange={(e) => setBarId(Number(e.target.value))}>
            {state!.bars.map((b) => (
              <option key={b.id} value={b.id} disabled={usedIds.has(b.id)}>
                {b.name}{usedIds.has(b.id) ? '(已添加)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label>目标位置(m / 行程 {selectedBar?.travel}m,当前 {selectedBar?.currentPosition.toFixed(1)}m)</label>
          <input type="number" step="0.5" value={target} onChange={(e) => setTarget(Number(e.target.value))} />
        </div>
        <div>
          <label>优先级</label>
          <select value={priority} onChange={(e) => setPriority(Number(e.target.value) as MovePriority)}>
            <option value={0}>{PRIORITY_LABEL[0]}</option>
            <option value={1}>{PRIORITY_LABEL[1]}</option>
            <option value={2}>{PRIORITY_LABEL[2]}</option>
          </select>
        </div>
        <div>
          <label>到位后卸除物件(可选)</label>
          <select value={removeItemId} onChange={(e) => setRemoveItemId(e.target.value)}>
            <option value="">不卸景</option>
            {selectedBar?.items
              .filter((it) => !selectedBar.removedItemIds.includes(it.id))
              .map((it) => (
                <option key={it.id} value={it.id}>{it.name}({it.weight}kg)</option>
              ))}
          </select>
        </div>
      </div>
      <button onClick={addMove} disabled={usedIds.has(barId)}>加入动作</button>

      <h4 style={{ marginTop: 18 }}>动作列表({cue.moves.length})</h4>
      <div className="scroll-area">
        <table>
          <thead>
            <tr><th>吊杆</th><th>目标(m)</th><th>优先级</th><th>卸景</th><th></th></tr>
          </thead>
          <tbody>
            {cue.moves.map((m, idx) => {
              const bar = state!.bars.find((b) => b.id === m.barId)!;
              return (
                <tr key={m.barId}>
                  <td className="mono">{barNameOf(m.barId)}</td>
                  <td>
                    <input
                      type="number"
                      style={{ width: 90 }}
                      value={m.target}
                      max={bar.travel}
                      min={0}
                      onChange={(e) => setMove(idx, { target: Number(e.target.value) })}
                    />
                  </td>
                  <td>
                    <select
                      style={{ width: 120 }}
                      value={m.priority}
                      onChange={(e) => setMove(idx, { priority: Number(e.target.value) as MovePriority })}
                    >
                      <option value={0}>{PRIORITY_LABEL[0]}</option>
                      <option value={1}>{PRIORITY_LABEL[1]}</option>
                      <option value={2}>{PRIORITY_LABEL[2]}</option>
                    </select>
                  </td>
                  <td className="muted" style={{ fontSize: 12.5 }}>
                    {m.removeItemIds?.length
                      ? m.removeItemIds
                          .map((id) => bar.items.find((it) => it.id === id)?.name ?? id)
                          .join('、')
                      : '—'}
                  </td>
                  <td><button className="small danger" onClick={() => delMove(idx)}>移除</button></td>
                </tr>
              );
            })}
            {cue.moves.length === 0 && (
              <tr><td colSpan={5} className="faint">还没有动作,从上方添加</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="toolbar" style={{ marginTop: 16 }}>
        <button className="primary" onClick={onSimulate}>
          试排(检查碰撞/配重/功率/时长)
        </button>
        <button onClick={onSave} disabled={busy || cue.moves.length === 0}>保存提示</button>
        <button className="ghost" onClick={onClose}>取消</button>
      </div>

      {snapshot && (
        <div style={{ marginTop: 18 }}>
          <h4>试排结果</h4>
          <ScheduleView schedule={snapshot} barNameOf={barNameOf} />
        </div>
      )}
    </Modal>
  );
}
