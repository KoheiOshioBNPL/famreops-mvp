import React, { useState, useMemo } from "react";
import {
  ClipboardList, ArrowRight, Clock, AlertTriangle, Users,
  Box, Home, FileText, ChevronLeft, Network, CheckCircle2, Sparkles,
} from "lucide-react";

/* ============================================================
   FamReOps — 生活再編 実行計画ジェネレーター（MVP）
   売るのは個別の「生活再編計画」。状況を入力すると、タスクの
   依存関係を解いて実行順序を生成し、時系列に割り付ける。
   ※ モックではなく、トポロジカルソート＋最早開始日計算で算出。
   ============================================================ */

const C = {
  paper: "#FAFAF8",
  card: "#FFFFFF",
  ink: "#16191C",
  ink2: "#4A5056",
  ink3: "#868D93",
  hair: "#D8DCDF",
  acc: "#0B6E4F",
  accBg: "#EAF2EE",
  data: "#1B3A57",
  dataBg: "#EAEFF4",
  flag: "#9A3B1B",
  flagBg: "#F6ECE7",
};
const FONT =
  "'Noto Sans JP','Hiragino Sans','Yu Gothic UI','Yu Gothic',sans-serif";

/* ---------- タスクカタログ（依存関係つき） ---------------- */
// show: 状況sでこのタスクが出現するか / prereq: 先行タスクid
// dur: 目安日数 / deadline: 引っ越し期限の対象か / expert: 専門家相談導線
// vendor: 推薦する生活事業者カテゴリ
const TASKS = [
  { id: "X_SAFE", title: "安全の確保・公的窓口への相談", cat: "安全", dur: 0, urgent: true,
    show: s => s.safetyRisk || s.housingUrgent || s.noSupport,
    prereq: [] },

  { id: "P_SORT", title: "荷物の仕分け", cat: "荷物", dur: 5,
    show: s => s.housing === "move" || s.hasUnneeded || s.needStorage,
    prereq: [] },
  { id: "P_BUY", title: "買取査定の依頼", cat: "荷物", dur: 3, vendor: "買取事業者",
    show: s => s.hasUnneeded, prereq: ["P_SORT"] },
  { id: "P_DISP", title: "不用品の処分見積", cat: "荷物", dur: 3, vendor: "不用品回収",
    show: s => s.hasUnneeded, prereq: ["P_SORT"] },
  { id: "P_VOL", title: "保管量の確定", cat: "荷物", dur: 2,
    show: s => s.needStorage, prereq: ["P_SORT"] },
  { id: "P_STORE", title: "保管先の契約", cat: "荷物", dur: 4, vendor: "トランクルーム",
    show: s => s.needStorage, prereq: ["P_VOL"] },

  { id: "H_FIND", title: "引っ越し先を探す", cat: "住まい", dur: 14, vendor: "不動産仲介",
    show: s => s.housing === "move" && !s.destKnown, prereq: [] },
  { id: "H_CONTRACT", title: "新居の契約", cat: "住まい", dur: 7, vendor: "不動産仲介",
    show: s => s.housing === "move",
    prereq: s => (s.destKnown ? [] : ["H_FIND"]) },
  { id: "H_MOVER", title: "引っ越し業者の手配", cat: "住まい", dur: 5, vendor: "引っ越し", deadline: true,
    show: s => s.housing === "move",
    prereq: s => ["H_CONTRACT", ...(s.needStorage ? ["P_STORE"] : [])] },
  { id: "H_OUT", title: "搬出", cat: "住まい", dur: 1, deadline: true,
    show: s => s.housing === "move",
    prereq: s => ["H_MOVER", ...(s.hasUnneeded ? ["P_DISP"] : [])] },
  { id: "H_IN", title: "搬入・荷ほどき", cat: "住まい", dur: 3,
    show: s => s.housing === "move", prereq: ["H_OUT"] },
  { id: "H_RESTORE", title: "旧居の原状回復・引き渡し", cat: "住まい", dur: 7, vendor: "ハウスクリーニング",
    show: s => s.housing === "move" && s.owned === "rent", prereq: ["H_OUT"] },

  { id: "L_LIFE", title: "ライフラインの開通", cat: "生活立ち上げ", dur: 3,
    show: s => s.housing === "move", prereq: ["H_CONTRACT"] },
  { id: "L_FURN", title: "家具・家電の準備", cat: "生活立ち上げ", dur: 5, vendor: "家具・家電",
    show: s => s.housing === "move", prereq: ["H_IN"] },

  { id: "D_NAME", title: "名義変更（不動産・口座など）", cat: "手続き", dur: 14,
    show: s => s.procs.name, prereq: [] },
  { id: "D_ADDR", title: "住所変更（役所・郵便・各種）", cat: "手続き", dur: 5,
    show: s => s.procs.addr,
    prereq: s => (s.housing === "move" ? ["H_IN"] : []) },
  { id: "D_UTIL", title: "公共料金の名義・住所変更", cat: "手続き", dur: 3,
    show: s => s.procs.utility,
    prereq: s => (s.housing === "move" ? ["H_CONTRACT"] : []) },
  { id: "D_PROP", title: "財産分与の手続き", cat: "手続き", dur: 30, expert: true,
    show: s => s.procs.property, prereq: [] },
  { id: "D_PENS", title: "年金分割の手続き", cat: "手続き", dur: 30, expert: true,
    show: s => s.procs.pension && s.type === "離婚", prereq: [] },

  { id: "S_SUPPORT", title: "気持ちの整理・専門家への相談", cat: "サポート", dur: 0, expert: true,
    show: s => s.wantSupport, prereq: [] },
];

const WINDOW_DAYS = { m1: 30, m3: 90, m6: 180 };

/* ---------- 順序生成エンジン ------------------------------ */
function resolvePrereq(t, s) {
  const p = typeof t.prereq === "function" ? t.prereq(s) : t.prereq;
  return p || [];
}

function generatePlan(s) {
  // 1. 出現タスクを決定
  const active = TASKS.filter(t => t.show(s));
  const activeIds = new Set(active.map(t => t.id));
  const byId = Object.fromEntries(active.map(t => [t.id, t]));

  // 2. 依存（出現中のものに限定）
  const prereqOf = {};
  active.forEach(t => {
    prereqOf[t.id] = resolvePrereq(t, s).filter(id => activeIds.has(id));
  });

  // 3. 最早開始日（最長パス）＋ 層（DAGの深さ）をメモ化で算出
  const es = {}, layer = {};
  function compute(id, seen = new Set()) {
    if (es[id] !== undefined) return es[id];
    if (seen.has(id)) { es[id] = 0; layer[id] = 0; return 0; } // 循環ガード
    seen.add(id);
    const ps = prereqOf[id];
    if (ps.length === 0) { es[id] = 0; layer[id] = 0; }
    else {
      let maxFin = 0, maxLayer = 0;
      ps.forEach(p => {
        const pes = compute(p, new Set(seen));
        maxFin = Math.max(maxFin, pes + byId[p].dur);
        maxLayer = Math.max(maxLayer, (layer[p] ?? 0) + 1);
      });
      es[id] = maxFin; layer[id] = maxLayer;
    }
    return es[id];
  }
  active.forEach(t => compute(t.id));

  // 4. 期限プレッシャー（引っ越し期限に対する超過判定）
  const deadlineDay = s.housing === "move" && s.moveWindow ? WINDOW_DAYS[s.moveWindow] : null;
  let criticalFinish = 0;
  active.forEach(t => {
    if (t.deadline) criticalFinish = Math.max(criticalFinish, es[t.id] + t.dur);
  });
  const overflow = deadlineDay !== null && criticalFinish > deadlineDay;

  // 5. バケット割り付け（作業の中心＝開始＋期間/2 で配置。依存に対し単調なので順序は保たれる）
  const mid = id => es[id] + byId[id].dur / 2;
  const bucketOf = id => (mid(id) <= 7 ? 0 : mid(id) <= 30 ? 1 : 2);
  const buckets = [[], [], []];
  active.forEach(t => buckets[bucketOf(t.id)].push(t));
  buckets.forEach(b =>
    b.sort((a, c) => es[a.id] - es[c.id] || (layer[a.id] - layer[c.id]) || a.title.localeCompare(c.title, "ja"))
  );

  // 6. 各タスクの「なぜ今か」を依存から生成
  const reason = {};
  active.forEach(t => {
    const ps = prereqOf[t.id].map(id => byId[id].title);
    if (ps.length === 0) reason[t.id] = "他の作業を待たずに、今すぐ始められます。";
    else reason[t.id] = `「${ps.join("」「")}」が終わってから着手します。`;
  });

  return { active, byId, prereqOf, es, layer, buckets, reason, deadlineDay, criticalFinish, overflow };
}

/* ---------- 共通UI部品 ------------------------------------ */
function CatTag({ cat }) {
  const map = {
    "荷物": [C.acc, C.accBg], "住まい": [C.data, C.dataBg],
    "手続き": [C.flag, C.flagBg], "生活立ち上げ": [C.data, C.dataBg],
    "サポート": [C.acc, C.accBg], "安全": [C.flag, C.flagBg],
  };
  const [fg, bg] = map[cat] || [C.ink2, "#EFEFEF"];
  return (
    <span style={{ color: fg, background: bg, fontSize: 12, fontWeight: 700, padding: "2px 8px", borderRadius: 3, whiteSpace: "nowrap" }}>
      {cat}
    </span>
  );
}

/* ============================================================
   入力画面
   ============================================================ */
function InputView({ value, onChange, onSubmit }) {
  const s = value;
  const set = patch => onChange({ ...s, ...patch });
  const setProc = (k, v) => onChange({ ...s, procs: { ...s.procs, [k]: v } });

  const Choice = ({ active, children, onClick }) => (
    <button onClick={onClick}
      style={{
        borderColor: active ? C.acc : C.hair,
        background: active ? C.accBg : C.card,
        color: active ? C.acc : C.ink,
        fontSize: 16, fontWeight: 500,
      }}
      className="border rounded-md px-4 py-3 text-left transition-colors flex-1 min-w-0">
      {children}
    </button>
  );
  const Check = ({ on, label, onClick }) => (
    <button onClick={onClick}
      style={{ borderColor: on ? C.acc : C.hair, background: on ? C.accBg : C.card }}
      className="border rounded-md px-4 py-3 flex items-center gap-3 text-left w-full transition-colors">
      <span style={{ borderColor: on ? C.acc : C.ink3, background: on ? C.acc : "#fff", width: 20, height: 20 }}
        className="rounded-sm border flex items-center justify-center shrink-0">
        {on && <CheckCircle2 size={16} color="#fff" />}
      </span>
      <span style={{ color: C.ink, fontSize: 16 }}>{label}</span>
    </button>
  );
  const Group = ({ icon, title, children }) => (
    <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
      <div className="flex items-center gap-2 mb-4">
        <span style={{ color: C.acc }}>{icon}</span>
        <h3 style={{ color: C.ink, fontSize: 17, fontWeight: 700 }}>{title}</h3>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );

  return (
    <div className="space-y-5">
      <div style={{ background: C.accBg, borderColor: C.acc }}
        className="border-l-4 rounded-r-md px-4 py-3">
        <p style={{ color: C.ink, fontSize: 15, lineHeight: 1.7 }}>
          いまの状況を選ぶだけで大丈夫です。<b style={{ color: C.acc }}>何から手をつければよいか</b>を、
          順番に並べてお返しします。
        </p>
      </div>

      <Group icon={<Users size={20} />} title="どんな再編ですか">
        <div className="flex gap-3">
          <Choice active={s.type === "離婚"} onClick={() => set({ type: "離婚" })}>離婚</Choice>
          <Choice active={s.type === "卒婚"} onClick={() => set({ type: "卒婚" })}>卒婚（別居して別々に暮らす）</Choice>
        </div>
      </Group>

      <Group icon={<Home size={20} />} title="これからの住まい">
        <div className="flex gap-3">
          <Choice active={s.housing === "stay"} onClick={() => set({ housing: "stay" })}>今の家に残る</Choice>
          <Choice active={s.housing === "move"} onClick={() => set({ housing: "move" })}>引っ越す</Choice>
        </div>
        {s.housing === "move" && (
          <>
            <div className="flex gap-3">
              <Choice active={s.destKnown === true} onClick={() => set({ destKnown: true })}>引っ越し先は決まっている</Choice>
              <Choice active={s.destKnown === false} onClick={() => set({ destKnown: false })}>引っ越し先はこれから探す</Choice>
            </div>
            <div className="flex gap-3">
              <Choice active={s.owned === "own"} onClick={() => set({ owned: "own" })}>今の家は持ち家</Choice>
              <Choice active={s.owned === "rent"} onClick={() => set({ owned: "rent" })}>今の家は賃貸</Choice>
            </div>
            <p style={{ color: C.ink2, fontSize: 14 }} className="pt-1">いつ頃までに引っ越したいですか</p>
            <div className="flex gap-3">
              <Choice active={s.moveWindow === "m1"} onClick={() => set({ moveWindow: "m1" })}>1か月以内</Choice>
              <Choice active={s.moveWindow === "m3"} onClick={() => set({ moveWindow: "m3" })}>3か月以内</Choice>
              <Choice active={s.moveWindow === "m6"} onClick={() => set({ moveWindow: "m6" })}>半年以内</Choice>
            </div>
          </>
        )}
      </Group>

      <Group icon={<Box size={20} />} title="荷物・持ち物">
        <Check on={s.hasUnneeded} label="使わない家財・処分や買取に出したい物がある"
          onClick={() => set({ hasUnneeded: !s.hasUnneeded })} />
        <Check on={s.needStorage} label="一時的に荷物を預けたい（保管が必要）"
          onClick={() => set({ needStorage: !s.needStorage })} />
      </Group>

      <Group icon={<FileText size={20} />} title="必要な手続き（あてはまるもの）">
        <Check on={s.procs.name} label="名義変更（不動産・口座など）" onClick={() => setProc("name", !s.procs.name)} />
        <Check on={s.procs.addr} label="住所変更（役所・郵便・各種）" onClick={() => setProc("addr", !s.procs.addr)} />
        <Check on={s.procs.utility} label="公共料金の名義・住所変更" onClick={() => setProc("utility", !s.procs.utility)} />
        <Check on={s.procs.property} label="財産分与" onClick={() => setProc("property", !s.procs.property)} />
        {s.type === "離婚" && (
          <Check on={s.procs.pension} label="年金分割" onClick={() => setProc("pension", !s.procs.pension)} />
        )}
      </Group>

      <Group icon={<AlertTriangle size={20} />} title="安全・緊急性">
        <Check on={s.safetyRisk} label="身の危険があり、緊急に避難する必要がある"
          onClick={() => set({ safetyRisk: !s.safetyRisk })} />
        <Check on={s.housingUrgent} label="住まいを失う切迫した事情がある"
          onClick={() => set({ housingUrgent: !s.housingUrgent })} />
        <Check on={s.noSupport} label="近くに頼れる人がいない"
          onClick={() => set({ noSupport: !s.noSupport })} />
      </Group>

      <Group icon={<Sparkles size={20} />} title="気持ちのこと">
        <Check on={s.wantSupport} label="不安や迷いを、必要なときに専門家へ相談したい"
          onClick={() => set({ wantSupport: !s.wantSupport })} />
      </Group>

      <button onClick={onSubmit}
        style={{ background: C.acc, fontSize: 18, fontWeight: 700 }}
        className="w-full rounded-lg py-4 text-white flex items-center justify-center gap-2 active:opacity-90">
        実行計画をつくる <ArrowRight size={20} />
      </button>
    </div>
  );
}

/* ============================================================
   実行計画（タイムライン）
   ============================================================ */
function TaskCard({ t, reason }) {
  return (
    <div style={{ borderColor: C.hair, background: C.card }} className="border rounded-md p-4">
      <div className="flex items-start justify-between gap-3 mb-2">
        <h4 style={{ color: C.ink, fontSize: 16, fontWeight: 700, lineHeight: 1.4 }}>{t.title}</h4>
        <CatTag cat={t.cat} />
      </div>
      <div style={{ color: C.ink2, fontSize: 14, lineHeight: 1.7 }} className="flex items-start gap-2">
        <Network size={15} style={{ color: C.ink3, marginTop: 3, flexShrink: 0 }} />
        <span>{reason}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3">
        {t.dur > 0 && (
          <span style={{ color: C.ink3, fontSize: 13 }} className="flex items-center gap-1">
            <Clock size={13} /> 目安 約{t.dur}日
          </span>
        )}
        {t.vendor && (
          <span style={{ color: C.acc, fontSize: 13, fontWeight: 500 }}>必要な業種：{t.vendor}</span>
        )}
        {t.expert && (
          <span style={{ color: C.data, fontSize: 13, fontWeight: 500 }} className="flex items-center gap-1">
            <Users size={13} /> 必要なとき専門家に相談
          </span>
        )}
      </div>
    </div>
  );
}

function TimelineView({ plan }) {
  const labels = ["第1週", "1か月のうちに", "3か月のうちに"];
  const subs = ["まず動き出すこと", "つづけて進めること", "落ち着いて仕上げること"];
  return (
    <div className="space-y-6">
      {plan.active.some(t => t.urgent) && (
        <div style={{ background: C.flagBg, borderColor: C.flag }} className="border rounded-md px-4 py-4 flex items-start gap-3">
          <AlertTriangle size={22} style={{ color: C.flag, flexShrink: 0, marginTop: 2 }} />
          <div>
            <p style={{ color: C.flag, fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
              まず、安全の確保を最優先にしてください
            </p>
            <p style={{ color: C.ink, fontSize: 14, lineHeight: 1.7 }}>
              身の危険や住まいを失う切迫した事情がある場合、生活再編の手続きより安全確保が先です。
              緊急時は警察（110番）、お住まいの自治体の配偶者暴力相談支援センターや福祉窓口にご相談ください。
            </p>
          </div>
        </div>
      )}

      <div style={{ background: C.dataBg, borderColor: C.data }} className="border-l-4 rounded-r-md px-4 py-3">
        <p style={{ color: C.ink, fontSize: 15, lineHeight: 1.7 }}>
          <b>{plan.active.length}件</b>のやることを、
          <b style={{ color: C.data }}>前後の依存関係を解いて</b>並べました。
          登録された依存関係に沿って並べ、工程上の手戻りを減らします。
        </p>
      </div>

      {plan.overflow && (
        <div style={{ background: C.flagBg, borderColor: C.flag }} className="border rounded-md px-4 py-3 flex items-start gap-3">
          <AlertTriangle size={20} style={{ color: C.flag, flexShrink: 0, marginTop: 2 }} />
          <p style={{ color: C.ink, fontSize: 14, lineHeight: 1.7 }}>
            希望の引っ越し時期に対し、引っ越し関連の工程が
            <b style={{ color: C.flag }}>最短でも約{plan.criticalFinish}日</b>かかる見込みです。
            早めに着手するか、時期の見直しをおすすめします。
          </p>
        </div>
      )}

      {plan.buckets.map((b, i) =>
        b.length === 0 ? null : (
          <section key={i}>
            <div className="flex items-baseline gap-3 mb-3">
              <h3 style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>{labels[i]}</h3>
              <span style={{ color: C.ink3, fontSize: 13 }}>{subs[i]}</span>
            </div>
            <div className="space-y-3 pl-4" style={{ borderLeft: `2px solid ${C.hair}` }}>
              {b.map(t => (
                <TaskCard key={t.id} t={t} reason={plan.reason[t.id]} />
              ))}
            </div>
          </section>
        )
      )}

      {plan.active.some(t => t.expert) && (
        <div style={{ background: C.accBg, borderColor: C.acc }} className="border rounded-md px-4 py-4">
          <p style={{ color: C.ink, fontSize: 15, fontWeight: 700, marginBottom: 4 }} className="flex items-center gap-2">
            <Users size={18} style={{ color: C.acc }} /> 専門家は「必要なときだけ」
          </p>
          <p style={{ color: C.ink2, fontSize: 14, lineHeight: 1.7 }}>
            すべてを誰かに任せる必要はありません。財産分与・年金分割や気持ちの整理など、
            判断に迷う場面では、あなたに合った専門家を適合推薦します
            <span style={{ color: C.ink3 }}>（検証済みのマッチング技術：EmoLawConnect）</span>。
          </p>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   順序の根拠（依存マップ＝DAG）
   ============================================================ */
function DagView({ plan }) {
  const { active, prereqOf, layer } = plan;
  const maxLayer = Math.max(0, ...active.map(t => layer[t.id]));
  const cols = Array.from({ length: maxLayer + 1 }, () => []);
  active.forEach(t => cols[layer[t.id]].push(t));
  cols.forEach(c => c.sort((a, b) => a.title.localeCompare(b.title, "ja")));

  const colW = 196, rowH = 64, padX = 16, padY = 24, nodeW = 168, nodeH = 44;
  const W = padX * 2 + maxLayer * colW + nodeW;
  const maxRows = Math.max(...cols.map(c => c.length), 1);
  const H = padY * 2 + (maxRows - 1) * rowH + nodeH;

  const pos = {};
  cols.forEach((c, ci) => {
    const colH = (c.length - 1) * rowH;
    const offset = (H - padY * 2 - colH) / 2;
    c.forEach((t, ri) => {
      pos[t.id] = { x: padX + ci * colW, y: padY + offset + ri * rowH };
    });
  });

  const catColor = cat =>
    cat === "荷物" ? C.acc : cat === "手続き" ? C.flag : cat === "サポート" ? C.acc : C.data;

  return (
    <div className="space-y-4">
      <div style={{ background: C.dataBg, borderColor: C.data }} className="border-l-4 rounded-r-md px-4 py-3">
        <p style={{ color: C.ink, fontSize: 15, lineHeight: 1.7 }}>
          実行順序は、タスク間の<b style={{ color: C.data }}>依存関係グラフ</b>を解いて決めています
          （矢印の元が終わってから、先に進めます）。左ほど早く着手する工程です。
        </p>
      </div>

      <div style={{ borderColor: C.hair, background: C.card }} className="border rounded-lg p-2 overflow-x-auto">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ minWidth: W }}>
          <defs>
            <marker id="ah" markerWidth="9" markerHeight="9" refX="7" refY="3" orient="auto" markerUnits="strokeWidth">
              <path d="M0,0 L7,3 L0,6 Z" fill={C.ink3} />
            </marker>
          </defs>
          {active.flatMap(t =>
            prereqOf[t.id].map(p => {
              const a = pos[p], b = pos[t.id];
              if (!a || !b) return null;
              const x1 = a.x + nodeW, y1 = a.y + nodeH / 2;
              const x2 = b.x, y2 = b.y + nodeH / 2;
              const mx = (x1 + x2) / 2;
              return (
                <path key={`${p}-${t.id}`}
                  d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`}
                  fill="none" stroke={C.ink3} strokeWidth="1.4" markerEnd="url(#ah)" opacity="0.7" />
              );
            })
          )}
          {active.map(t => {
            const p = pos[t.id];
            const col = catColor(t.cat);
            return (
              <g key={t.id}>
                <rect x={p.x} y={p.y} width={nodeW} height={nodeH} rx="4" fill="#fff" stroke={col} strokeWidth="1.5" />
                <rect x={p.x} y={p.y} width="4" height={nodeH} fill={col} />
                <text x={p.x + 14} y={p.y + nodeH / 2 + 5} fontFamily={FONT} fontSize="13" fontWeight="600" fill={C.ink}>
                  {t.title.length > 11 ? t.title.slice(0, 10) + "…" : t.title}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p style={{ color: C.ink3, fontSize: 12, fontStyle: "italic" }}>
        固定タスクカタログと依存関係DAGから、各タスクの最早開始日を算出。
        将来は時間枠・予算・事業者容量を含む制約最適化へ拡張する。
      </p>
    </div>
  );
}

/* ============================================================
   ルート
   ============================================================ */
const INIT = {
  type: "離婚", housing: "move", destKnown: false, owned: "own",
  moveWindow: "m3", hasUnneeded: true, needStorage: true,
  procs: { name: true, addr: true, utility: true, property: true, pension: false },
  wantSupport: true,
  safetyRisk: false, housingUrgent: true, noSupport: false,
};

export default function FamReOps({ _initStage = "input", _initTab = "timeline" } = {}) {
  const [stage, setStage] = useState(_initStage); // input | result
  const [tab, setTab] = useState(_initTab);        // timeline | dag
  const [situation, setSituation] = useState(INIT);
  const plan = useMemo(() => generatePlan(situation), [situation]);

  return (
    <div style={{ background: C.paper, fontFamily: FONT, color: C.ink }} className="min-h-screen w-full">
      <header style={{ borderColor: C.hair, background: C.card }} className="border-b sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-5 py-3 flex items-center justify-between">
          <div className="flex items-baseline gap-2">
            <span style={{ color: C.acc, fontSize: 20, fontWeight: 800, letterSpacing: "-0.01em" }}>FamReOps</span>
            <span style={{ color: C.ink3, fontSize: 12 }} className="hidden sm:inline">生活再編 実行計画</span>
          </div>
          {stage === "result" && (
            <button onClick={() => setStage("input")}
              style={{ color: C.ink2, borderColor: C.hair, fontSize: 14, padding: "6px 12px" }}
              className="border rounded-md flex items-center gap-1 active:opacity-80">
              <ChevronLeft size={15} /> 状況を直す
            </button>
          )}
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-6">
        {stage === "input" && (
          <>
            <h1 style={{ color: C.ink, fontSize: 24, fontWeight: 700, marginBottom: 4 }}>
              あなただけの「生活再編の段取り」をつくります
            </h1>
            <p style={{ color: C.ink2, fontSize: 15, marginBottom: 24, lineHeight: 1.7 }}>
              相談先を紹介するのではなく、<b>何を・どの順番で進めるか</b>を計画にして、実行まで伴走します。
            </p>
            <InputView value={situation} onChange={setSituation}
              onSubmit={() => { setStage("result"); setTab("timeline"); }} />
          </>
        )}

        {stage === "result" && (
          <>
            <div className="flex gap-2 mb-5">
              {[["timeline", "実行計画", <ClipboardList size={16} key="a" />],
                ["dag", "順序の根拠", <Network size={16} key="b" />]].map(([k, lab, ic]) => (
                <button key={k} onClick={() => setTab(k)}
                  style={{
                    background: tab === k ? C.ink : "#fff",
                    color: tab === k ? "#fff" : C.ink2,
                    borderColor: tab === k ? C.ink : C.hair,
                    fontSize: 14, fontWeight: 500,
                  }}
                  className="border rounded-md px-4 py-2 flex items-center gap-2 transition-colors">
                  {ic}{lab}
                </button>
              ))}
            </div>
            {tab === "timeline" ? <TimelineView plan={plan} /> : <DagView plan={plan} />}

            <footer style={{ color: C.ink3, borderColor: C.hair, fontSize: 12, lineHeight: 1.7 }} className="border-t mt-8 pt-4">
              FamReOps MVP — 状況入力からタスクの依存関係を解いて実行順序を生成。
              人手併用のサービスとして開始し、運用データの蓄積に応じてSaaS化します。
              順序生成はLLMではなくルールエンジンと依存関係DAGで算出しています。
              <br />
              ※ 本サービスは生活再編の段取り支援であり、法律・医療・安全上の助言を行うものではありません。
              緊急時や専門的判断が必要な場合は、公的窓口や有資格の専門家にご相談ください。
            </footer>
          </>
        )}
      </main>
    </div>
  );
}

export { generatePlan, DagView, TimelineView, InputView, INIT, C, FONT };
