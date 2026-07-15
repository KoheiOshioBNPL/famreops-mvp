import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronLeft,
  ClipboardList,
  Clock,
  FileText,
  Home,
  Network,
  Sparkles,
  Users,
} from "lucide-react";

/* ============================================================
   暮らし再編コンシェルジュ｜FamReOps（かわさき応募MVP）

   住まい・荷物・家財・移動・管理・生活の6領域を整理し、
   登録された依存関係に基づいて、着手順と準備事項を提示する。

   現時点の実装範囲：
   - 構造化入力
   - ルールによるタスク抽出
   - 依存関係DAGによる最早開始日の算出
   - 1週間・1か月・3か月の工程表示
   - 見積・相談前の不足情報と準備条件の整理

   本MVPは法律・契約・医療等の判断や、事業者の予約・推薦を行わない。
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
  amber: "#8A5A00",
  amberBg: "#FFF5D9",
};

const FONT =
  "'Noto Sans JP','Hiragino Sans','Yu Gothic UI','Yu Gothic',sans-serif";

const SCENARIO_LABELS = {
  separate: "夫婦で住まいを分けたい（別居）",
  sotsukon: "婚姻関係を続けながら暮らし方を分けたい（卒婚）",
  divorceMove: "離婚に伴う住み替え・家財整理を進めたい",
  postDivorce: "離婚後の新しい生活を整えたい",
  downsizing: "現在の家を整理して住み替えたい",
  parentSupport: "親の住まい・荷物を整理したい",
  undecided: "まだ方針を決めていない",
};

const RESIDENCE_LABELS = {
  stay: "今の住まいに住み続ける",
  move: "新しい住まいへ移る",
  temporary: "いったん仮住まいへ移る",
  undecided: "まだ決めていない",
};

const CURRENT_HOME_LABELS = {
  ownHouse: "持ち家（一戸建て）",
  ownCondo: "持ち家（マンション）",
  rent: "賃貸住宅",
  family: "家族・親族名義の住まい",
  unknown: "分からない・確認が必要",
};

const OWNER_PLAN_LABELS = {
  continue: "保有を続ける",
  sell: "売却を検討する",
  rentOut: "賃貸化を検討する",
  vacant: "当面は空き家として管理する",
  undecided: "まだ決めていない",
};

const WINDOW_DAYS = { m1: 30, m3: 90, m6: 180, later: 365 };

const IS_OWNER = new Set(["ownHouse", "ownCondo"]);
const IS_MOVING = new Set(["move", "temporary"]);
const SPLIT_SCENARIOS = new Set([
  "separate",
  "sotsukon",
  "divorceMove",
  "postDivorce",
]);

function anyTrue(obj) {
  return Object.values(obj || {}).some(Boolean);
}

/* ---------- タスクカタログ（依存関係つき） ----------------
   show: 入力状態からタスクを出す条件
   prereq: 先行タスクID
   dur: 目安日数
   deadline: 引越し希望時期との比較対象
   vendor: 必要になり得る生活事業者カテゴリ
   consult: 判断を依頼する可能性がある専門家・公的窓口カテゴリ
   requirements: 見積・相談前にそろえる条件
   ----------------------------------------------------------- */
const TASKS = [
  {
    id: "X_SAFE",
    title: "安全の確保と緊急の相談先確認",
    cat: "安全",
    dur: 0,
    urgent: true,
    show: s => s.safetyRisk || s.housingUrgent,
    prereq: [],
    consult: "警察・自治体の相談窓口等",
  },
  {
    id: "X_SUPPORT",
    title: "連絡できる人・支援先を確保する",
    cat: "生活",
    dur: 1,
    show: s => s.noSupport,
    prereq: [],
    consult: "地域包括支援センター・自治体窓口等",
  },
  {
    id: "A_SCOPE",
    title: "今回の暮らし再編の範囲を整理する",
    cat: "生活",
    dur: 1,
    show: s => Boolean(s.scenario),
    prereq: s => (s.safetyRisk || s.housingUrgent ? ["X_SAFE"] : []),
  },
  {
    id: "A_PRIORITY",
    title: "急ぐこと・後回しにすることを分ける",
    cat: "生活",
    dur: 1,
    show: s => Boolean(s.scenario),
    prereq: ["A_SCOPE"],
  },
  {
    id: "A_BUDGET",
    title: "予算上限と初期費用を整理する",
    cat: "生活",
    dur: 2,
    show: s => s.life.budget,
    prereq: ["A_SCOPE"],
    consult: "必要に応じてFP・金融機関等",
  },

  /* 住まい */
  {
    id: "H_CURRENT",
    title: "現在の住まいの契約・所有条件を確認する",
    cat: "住まい",
    dur: 2,
    show: s => Boolean(s.currentHome),
    prereq: ["A_SCOPE"],
    requirements: ["所有者・契約者", "住宅ローン・賃貸契約", "管理費・修繕積立金"],
  },
  {
    id: "H_COMPARE",
    title: "今後の住まい方の選択肢を比較する",
    cat: "住まい",
    dur: 5,
    show: s => s.futureResidence === "undecided" || s.ownerPlan === "undecided",
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
  },
  {
    id: "H_STAY",
    title: "今の住まいを継続する条件を整理する",
    cat: "住まい",
    dur: 3,
    show: s => s.futureResidence === "stay",
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
  },
  {
    id: "H_FIND",
    title: "新しい住まいの条件を整理して探す",
    cat: "住まい",
    dur: 14,
    show: s => IS_MOVING.has(s.futureResidence) && s.destinationKnown === false,
    prereq: ["A_PRIORITY"],
    vendor: "不動産仲介・住まい相談",
    requirements: ["希望地域", "家賃・購入予算", "入居希望日", "必要な広さ・設備"],
  },
  {
    id: "H_TEMP",
    title: "仮住まいの期間と必要条件を決める",
    cat: "住まい",
    dur: 3,
    show: s => s.futureResidence === "temporary",
    prereq: ["A_PRIORITY"],
    vendor: "短期賃貸・住まい相談",
    requirements: ["仮住まい期間", "家具家電の要否", "保管荷物量", "予算上限"],
  },
  {
    id: "H_CONTRACT",
    title: "新居・仮住まいの契約条件を確認する",
    cat: "住まい",
    dur: 7,
    show: s => IS_MOVING.has(s.futureResidence),
    prereq: s => {
      const prereqs = ["A_PRIORITY"];
      if (s.futureResidence === "temporary") prereqs.push("H_TEMP");
      if (s.destinationKnown === false) prereqs.push("H_FIND");
      return prereqs;
    },
    consult: "契約内容は必要に応じて不動産事業者・専門家へ確認",
  },
  {
    id: "H_KEEP",
    title: "持ち家を保有し続ける管理条件を整理する",
    cat: "管理",
    dur: 3,
    show: s => s.ownerPlan === "continue" && IS_MOVING.has(s.futureResidence),
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
    requirements: ["管理担当者", "固定費", "鍵", "巡回・修繕方法"],
  },
  {
    id: "H_SELL",
    title: "売却前の条件と査定依頼項目を整理する",
    cat: "住まい",
    dur: 7,
    show: s => s.ownerPlan === "sell",
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
    vendor: "不動産会社",
    requirements: ["登記事項・名義", "住宅ローン残高", "希望時期", "家財の残置状況"],
  },
  {
    id: "H_RENTOUT",
    title: "賃貸化の条件と管理方法を整理する",
    cat: "住まい",
    dur: 7,
    show: s => s.ownerPlan === "rentOut",
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
    vendor: "賃貸管理会社",
    requirements: ["名義・ローン条件", "修繕状況", "募集開始時期", "管理委託の範囲"],
  },
  {
    id: "H_VACANT",
    title: "空き家として管理する期間と方法を決める",
    cat: "管理",
    dur: 4,
    show: s => s.ownerPlan === "vacant",
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
    vendor: "空き家管理事業者",
    requirements: ["管理期間", "巡回頻度", "鍵の保管", "郵便・換気・通水の対応"],
  },

  /* 荷物 */
  {
    id: "P_RULE",
    title: "荷物を分ける基準を決める",
    cat: "荷物",
    dur: 2,
    show: s =>
      SPLIT_SCENARIOS.has(s.scenario) ||
      s.scenario === "parentSupport" ||
      anyTrue(s.belongings),
    prereq: ["A_PRIORITY"],
  },
  {
    id: "P_SORT",
    title: "持ち出す・残す・保留する荷物を仕分ける",
    cat: "荷物",
    dur: 5,
    show: s =>
      s.belongings.take ||
      s.belongings.shared ||
      s.belongings.memories ||
      s.belongings.sell ||
      s.belongings.dispose ||
      s.belongings.storage ||
      IS_MOVING.has(s.futureResidence),
    prereq: ["P_RULE"],
  },
  {
    id: "P_SHARED",
    title: "共有物・判断保留品の一覧を作る",
    cat: "荷物",
    dur: 3,
    show: s => s.belongings.shared,
    prereq: ["P_SORT"],
  },
  {
    id: "P_MEMORY",
    title: "思い出品・形見を別枠で整理する",
    cat: "荷物",
    dur: 3,
    show: s => s.belongings.memories,
    prereq: ["P_SORT"],
  },
  {
    id: "P_BUY",
    title: "買取対象と査定条件を整理する",
    cat: "荷物",
    dur: 3,
    show: s => s.belongings.sell,
    prereq: ["P_SORT"],
    vendor: "買取事業者",
    requirements: ["品目・数量", "写真", "搬出可否", "希望時期"],
  },
  {
    id: "P_DISPOSE",
    title: "処分対象と自治体ルールを確認する",
    cat: "荷物",
    dur: 3,
    show: s => s.belongings.dispose,
    prereq: ["P_SORT"],
    vendor: "家財整理・処分事業者",
    requirements: ["品目・数量", "粗大ごみ区分", "搬出条件", "希望時期"],
  },
  {
    id: "P_VOLUME",
    title: "一時保管する荷物量を確定する",
    cat: "荷物",
    dur: 2,
    show: s => s.belongings.storage,
    prereq: ["P_SORT"],
  },
  {
    id: "P_STORAGE",
    title: "保管期間と保管先の条件を比較する",
    cat: "荷物",
    dur: 4,
    show: s => s.belongings.storage,
    prereq: ["P_VOLUME"],
    vendor: "トランクルーム・保管事業者",
    requirements: ["荷物量", "保管期間", "出し入れ頻度", "温湿度・セキュリティ条件"],
  },

  /* 家財 */
  {
    id: "F_LARGE",
    title: "大型家具・家電の採寸と搬出条件を確認する",
    cat: "家財",
    dur: 3,
    show: s => s.furnishings.large,
    prereq: ["P_SORT"],
    requirements: ["寸法", "搬出経路", "エレベーター", "分解の要否"],
  },
  {
    id: "F_APPLIANCE",
    title: "残す・運ぶ・買い替える家電を決める",
    cat: "家財",
    dur: 3,
    show: s => s.furnishings.appliances,
    prereq: ["P_SORT"],
  },
  {
    id: "F_CLEAN",
    title: "清掃範囲と作業希望日を決める",
    cat: "家財",
    dur: 2,
    show: s => s.furnishings.cleaning,
    prereq: ["P_SORT"],
    vendor: "ハウスクリーニング",
    requirements: ["清掃場所", "空室・在室", "家財の残置", "希望日"],
  },
  {
    id: "F_RESTORE",
    title: "原状回復・修繕が必要な箇所を確認する",
    cat: "家財",
    dur: 4,
    show: s => s.furnishings.restore,
    prereq: ["P_SORT"],
    vendor: "修繕・原状回復事業者",
    requirements: ["修繕箇所", "写真", "契約上の負担範囲", "引き渡し日"],
  },

  /* 移動 */
  {
    id: "M_CONDITION",
    title: "引越し見積に必要な条件をそろえる",
    cat: "移動",
    dur: 2,
    show: s => IS_MOVING.has(s.futureResidence),
    prereq: s => [
      "H_CONTRACT",
      ...(s.belongings.storage ? ["P_STORAGE"] : []),
      ...(s.furnishings.large ? ["F_LARGE"] : []),
    ],
    requirements: ["搬出元・搬入先", "希望日", "荷物量", "建物の搬出入条件"],
  },
  {
    id: "M_MULTI",
    title: "複数の搬出先ごとに荷物を分ける",
    cat: "移動",
    dur: 3,
    show: s => s.movement.multipleDestinations,
    prereq: ["P_SORT"],
  },
  {
    id: "M_ACCESS",
    title: "搬出入経路・駐車・エレベーター条件を確認する",
    cat: "移動",
    dur: 2,
    show: s => s.movement.accessConstraints,
    prereq: s => [
      ...(s.furnishings.large ? ["F_LARGE"] : []),
      ...(IS_MOVING.has(s.futureResidence) ? ["H_CONTRACT"] : []),
    ],
  },
  {
    id: "M_LONG",
    title: "遠距離移動の追加費用と日程を確認する",
    cat: "移動",
    dur: 3,
    show: s => s.movement.longDistance,
    prereq: ["M_CONDITION"],
  },
  {
    id: "M_QUOTES",
    title: "同じ条件で複数の引越し見積を取る",
    cat: "移動",
    dur: 5,
    show: s => IS_MOVING.has(s.futureResidence),
    prereq: s => [
      "M_CONDITION",
      ...(s.movement.multipleDestinations ? ["M_MULTI"] : []),
      ...(s.movement.accessConstraints ? ["M_ACCESS"] : []),
      ...(s.movement.longDistance ? ["M_LONG"] : []),
    ],
    vendor: "引越し・運送事業者",
    requirements: ["搬出入住所", "候補日", "荷物量", "保管・処分・複数配送の有無"],
  },
  {
    id: "M_DATE",
    title: "引越し・保管・清掃の日程を一本化する",
    cat: "移動",
    dur: 2,
    deadline: true,
    show: s => IS_MOVING.has(s.futureResidence),
    prereq: s => [
      "M_QUOTES",
      ...(s.furnishings.cleaning ? ["F_CLEAN"] : []),
      ...(s.furnishings.restore ? ["F_RESTORE"] : []),
    ],
  },
  {
    id: "M_OUT",
    title: "搬出・引越しを実施する",
    cat: "移動",
    dur: 1,
    deadline: true,
    show: s => IS_MOVING.has(s.futureResidence),
    prereq: s => [
      "M_DATE",
      ...(s.belongings.dispose ? ["P_DISPOSE"] : []),
      ...(s.belongings.sell ? ["P_BUY"] : []),
    ],
  },
  {
    id: "M_IN",
    title: "搬入・荷ほどき・不足品確認を行う",
    cat: "移動",
    dur: 3,
    show: s => IS_MOVING.has(s.futureResidence),
    prereq: ["M_OUT"],
  },

  /* 管理 */
  {
    id: "G_KEYS",
    title: "鍵の保管者と受け渡し方法を決める",
    cat: "管理",
    dur: 1,
    show: s => s.management.keys,
    prereq: ["A_PRIORITY"],
  },
  {
    id: "G_MAIL",
    title: "郵便物の転送・受取方法を決める",
    cat: "管理",
    dur: 2,
    show: s => s.management.mail,
    prereq: ["A_PRIORITY"],
  },
  {
    id: "G_FIXED",
    title: "管理費・保険・固定費の支払担当を整理する",
    cat: "管理",
    dur: 3,
    show: s => s.management.fixedCosts,
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
  },
  {
    id: "G_VACANCY",
    title: "空室中の巡回・換気・通水方法を決める",
    cat: "管理",
    dur: 3,
    show: s => s.management.vacancy || s.ownerPlan === "vacant",
    prereq: s => [
      ...(s.ownerPlan === "vacant" ? ["H_VACANT"] : ["A_PRIORITY"]),
    ],
    vendor: "空き家・留守宅管理事業者",
    requirements: ["管理期間", "巡回頻度", "鍵", "緊急連絡先"],
  },
  {
    id: "G_REPAIR",
    title: "修繕の優先順位と見積条件を整理する",
    cat: "管理",
    dur: 4,
    show: s => s.management.repair,
    prereq: s => ["A_PRIORITY", ...(s.currentHome ? ["H_CURRENT"] : [])],
    vendor: "修繕・住宅メンテナンス事業者",
    requirements: ["修繕箇所", "写真", "緊急度", "予算"],
  },
  {
    id: "G_HANDOVER",
    title: "旧居の引き渡し条件を確認する",
    cat: "管理",
    dur: 3,
    show: s => s.currentHome === "rent" && IS_MOVING.has(s.futureResidence),
    prereq: s => [
      "M_OUT",
      ...(s.furnishings.restore ? ["F_RESTORE"] : []),
      ...(s.furnishings.cleaning ? ["F_CLEAN"] : []),
    ],
    consult: "賃貸借契約の内容は管理会社等へ確認",
  },

  /* 生活 */
  {
    id: "L_UTIL",
    title: "電気・ガス・水道・通信の開始日をそろえる",
    cat: "生活",
    dur: 3,
    show: s => s.life.utilities,
    prereq: s => (IS_MOVING.has(s.futureResidence) ? ["H_CONTRACT"] : ["A_PRIORITY"]),
  },
  {
    id: "L_ADDRESS",
    title: "住所・郵便・必要な登録変更を一覧化する",
    cat: "生活",
    dur: 4,
    show: s => s.life.address,
    prereq: s => (IS_MOVING.has(s.futureResidence) ? ["M_IN"] : ["A_PRIORITY"]),
  },
  {
    id: "L_FURN",
    title: "新生活に必要な家具・家電をそろえる",
    cat: "生活",
    dur: 5,
    show: s => s.life.furniture,
    prereq: s => (IS_MOVING.has(s.futureResidence) ? ["M_IN"] : ["A_PRIORITY"]),
    vendor: "家具・家電販売・設置事業者",
    requirements: ["必要品一覧", "設置場所寸法", "搬入日", "予算"],
  },
  {
    id: "L_ROUTE",
    title: "通院・買物・交通など生活導線を確認する",
    cat: "生活",
    dur: 3,
    show: s => s.life.dailyRoute,
    prereq: s => (IS_MOVING.has(s.futureResidence) ? ["H_CONTRACT"] : ["A_PRIORITY"]),
  },
  {
    id: "L_FAMILY",
    title: "家族・親族への説明用メモを作る",
    cat: "生活",
    dur: 2,
    show: s => s.life.familyMemo,
    prereq: ["A_SCOPE", "A_PRIORITY"],
  },

  /* 専門確認：本MVPでは判断しない */
  {
    id: "E_REAL",
    title: "不動産の名義・共有関係の確認事項を整理する",
    cat: "専門確認",
    dur: 1,
    show: s => s.checks.realEstate,
    prereq: s => ["A_SCOPE", ...(s.currentHome ? ["H_CURRENT"] : [])],
    consult: "不動産会社・司法書士・弁護士等",
  },
  {
    id: "E_LEGAL",
    title: "離婚・財産分与等の専門確認事項を整理する",
    cat: "専門確認",
    dur: 1,
    show: s => s.checks.legal,
    prereq: ["A_SCOPE"],
    consult: "弁護士・公的法律相談等",
  },
  {
    id: "E_FIN",
    title: "年金・保険・税の確認事項を整理する",
    cat: "専門確認",
    dur: 1,
    show: s => s.checks.finance,
    prereq: ["A_SCOPE"],
    consult: "年金事務所・保険会社・税理士・FP等",
  },
  {
    id: "E_SUPPORT",
    title: "心理面・生活面の相談先候補を整理する",
    cat: "専門確認",
    dur: 1,
    show: s => s.checks.support,
    prereq: ["A_SCOPE"],
    consult: "自治体窓口・地域包括支援センター・心理職等",
  },
];

/* ---------- 順序生成エンジン ------------------------------ */
function resolvePrereq(task, situation) {
  const prereq =
    typeof task.prereq === "function" ? task.prereq(situation) : task.prereq;
  return prereq || [];
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function getMissingInfo(s) {
  const missing = [];
  if (!s.scenario) missing.push("今回の暮らし再編の目的");
  if (!s.futureResidence) missing.push("今後の住まい方針");
  if (!s.currentHome) missing.push("現在の住まいの所有・契約形態");

  if (IS_OWNER.has(s.currentHome) && !s.ownerPlan) {
    missing.push("現在の持ち家を今後どう扱うか");
  }
  if (IS_MOVING.has(s.futureResidence) && s.destinationKnown === null) {
    missing.push("移転先が決まっているか");
  }
  if (IS_MOVING.has(s.futureResidence) && !s.moveWindow) {
    missing.push("希望する移転時期");
  }
  if (!s.life.budget) missing.push("使える予算と初期費用の上限");

  return missing;
}

function getWarnings(s) {
  const warnings = [];
  if (
    s.futureResidence === "stay" &&
    ["sell", "rentOut", "vacant"].includes(s.ownerPlan)
  ) {
    warnings.push(
      "「今の住まいに住み続ける」と、現在の家を売却・賃貸化・空き家管理する方針が同時に選ばれています。"
    );
  }
  if (s.futureResidence === "stay" && s.destinationKnown !== null) {
    warnings.push("住み続ける場合、移転先に関する入力は不要です。");
  }
  return warnings;
}

function buildShareMemo(s) {
  const parts = [];
  if (s.scenario) parts.push(`目的：${SCENARIO_LABELS[s.scenario]}`);
  if (s.futureResidence) parts.push(`今後の住まい：${RESIDENCE_LABELS[s.futureResidence]}`);
  if (s.currentHome) parts.push(`現在の住まい：${CURRENT_HOME_LABELS[s.currentHome]}`);
  if (IS_OWNER.has(s.currentHome) && s.ownerPlan) {
    parts.push(`現在の家の扱い：${OWNER_PLAN_LABELS[s.ownerPlan]}`);
  }
  if (IS_MOVING.has(s.futureResidence)) {
    const dest =
      s.destinationKnown === true
        ? "移転先は決定済み"
        : s.destinationKnown === false
          ? "移転先はこれから探す"
          : "移転先は未確認";
    parts.push(dest);
  }
  return parts.join("／");
}

function generatePlan(s) {
  const active = TASKS.filter(task => task.show(s));
  const activeIds = new Set(active.map(task => task.id));
  const byId = Object.fromEntries(active.map(task => [task.id, task]));

  const prereqOf = {};
  active.forEach(task => {
    prereqOf[task.id] = resolvePrereq(task, s).filter(id => activeIds.has(id));
  });

  const es = {};
  const layer = {};

  function compute(id, seen = new Set()) {
    if (es[id] !== undefined) return es[id];
    if (seen.has(id)) {
      es[id] = 0;
      layer[id] = 0;
      return 0;
    }

    seen.add(id);
    const prereqs = prereqOf[id] || [];

    if (prereqs.length === 0) {
      es[id] = 0;
      layer[id] = 0;
    } else {
      let maxFinish = 0;
      let maxLayer = 0;
      prereqs.forEach(prereqId => {
        const prereqStart = compute(prereqId, new Set(seen));
        maxFinish = Math.max(maxFinish, prereqStart + byId[prereqId].dur);
        maxLayer = Math.max(maxLayer, (layer[prereqId] ?? 0) + 1);
      });
      es[id] = maxFinish;
      layer[id] = maxLayer;
    }

    return es[id];
  }

  active.forEach(task => compute(task.id));

  const deadlineDay =
    IS_MOVING.has(s.futureResidence) && s.moveWindow
      ? WINDOW_DAYS[s.moveWindow]
      : null;

  let criticalFinish = 0;
  active.forEach(task => {
    if (task.deadline) {
      criticalFinish = Math.max(criticalFinish, es[task.id] + task.dur);
    }
  });
  const overflow = deadlineDay !== null && criticalFinish > deadlineDay;

  const midpoint = id => es[id] + byId[id].dur / 2;
  const bucketOf = id => (midpoint(id) <= 7 ? 0 : midpoint(id) <= 30 ? 1 : 2);
  const buckets = [[], [], []];

  active.forEach(task => buckets[bucketOf(task.id)].push(task));
  buckets.forEach(bucket =>
    bucket.sort(
      (a, b) =>
        es[a.id] - es[b.id] ||
        layer[a.id] - layer[b.id] ||
        a.title.localeCompare(b.title, "ja")
    )
  );

  const reason = {};
  active.forEach(task => {
    const prereqTitles = prereqOf[task.id].map(id => byId[id].title);
    reason[task.id] =
      prereqTitles.length === 0
        ? "他の作業を待たずに着手できます。"
        : `「${prereqTitles.join("」「")}」が終わってから着手します。`;
  });

  const vendors = unique(active.map(task => task.vendor));
  const consults = unique(active.map(task => task.consult));
  const requirements = unique(active.flatMap(task => task.requirements || []));
  const missing = getMissingInfo(s);
  const warnings = getWarnings(s);
  const shareMemo = buildShareMemo(s);

  const domainCounts = Object.fromEntries(
    ["住まい", "荷物", "家財", "移動", "管理", "生活"].map(domain => [
      domain,
      active.filter(task => task.cat === domain).length,
    ])
  );

  return {
    active,
    byId,
    prereqOf,
    es,
    layer,
    buckets,
    reason,
    deadlineDay,
    criticalFinish,
    overflow,
    vendors,
    consults,
    requirements,
    missing,
    warnings,
    shareMemo,
    domainCounts,
  };
}

/* ---------- 共通UI部品 ------------------------------------ */
function CatTag({ cat }) {
  const map = {
    住まい: [C.data, C.dataBg],
    荷物: [C.acc, C.accBg],
    家財: [C.amber, C.amberBg],
    移動: [C.data, C.dataBg],
    管理: [C.flag, C.flagBg],
    生活: [C.acc, C.accBg],
    専門確認: [C.data, C.dataBg],
    安全: [C.flag, C.flagBg],
  };
  const [fg, bg] = map[cat] || [C.ink2, "#EFEFEF"];

  return (
    <span
      style={{
        color: fg,
        background: bg,
        fontSize: 12,
        fontWeight: 700,
        padding: "2px 8px",
        borderRadius: 3,
        whiteSpace: "nowrap",
      }}
    >
      {cat}
    </span>
  );
}

function InfoList({ items, emptyText }) {
  if (!items.length) {
    return <p style={{ color: C.ink3, fontSize: 14 }}>{emptyText}</p>;
  }

  return (
    <ul className="space-y-2">
      {items.map(item => (
        <li key={item} className="flex items-start gap-2">
          <CheckCircle2 size={16} style={{ color: C.acc, marginTop: 3, flexShrink: 0 }} />
          <span style={{ color: C.ink2, fontSize: 14, lineHeight: 1.7 }}>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/* ============================================================
   入力画面
   ============================================================ */
function InputView({ value, onChange, onSubmit }) {
  const s = value;
  const set = patch => onChange({ ...s, ...patch });
  const setNested = (group, key, nextValue) =>
    onChange({ ...s, [group]: { ...s[group], [key]: nextValue } });

  const setCurrentHome = currentHome => {
    set({
      currentHome,
      ownerPlan: IS_OWNER.has(currentHome) ? s.ownerPlan : "",
    });
  };

  const setFutureResidence = futureResidence => {
    set({
      futureResidence,
      destinationKnown: IS_MOVING.has(futureResidence) ? s.destinationKnown : null,
      moveWindow: IS_MOVING.has(futureResidence) ? s.moveWindow : "",
    });
  };

  const Choice = ({ active, children, onClick }) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        borderColor: active ? C.acc : C.hair,
        background: active ? C.accBg : C.card,
        color: active ? C.acc : C.ink,
        fontSize: 15,
        fontWeight: active ? 700 : 500,
        lineHeight: 1.6,
      }}
      className="border rounded-md px-4 py-3 text-left transition-colors w-full"
    >
      {children}
    </button>
  );

  const Check = ({ on, label, onClick }) => (
    <button
      type="button"
      onClick={onClick}
      style={{ borderColor: on ? C.acc : C.hair, background: on ? C.accBg : C.card }}
      className="border rounded-md px-4 py-3 flex items-start gap-3 text-left w-full transition-colors"
    >
      <span
        style={{
          borderColor: on ? C.acc : C.ink3,
          background: on ? C.acc : "#fff",
          width: 20,
          height: 20,
          marginTop: 2,
        }}
        className="rounded-sm border flex items-center justify-center shrink-0"
      >
        {on && <CheckCircle2 size={16} color="#fff" />}
      </span>
      <span style={{ color: C.ink, fontSize: 15, lineHeight: 1.6 }}>{label}</span>
    </button>
  );

  const Group = ({ icon, title, note, children }) => (
    <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
      <div className="flex items-start gap-2 mb-4">
        <span style={{ color: C.acc, marginTop: 1 }}>{icon}</span>
        <div>
          <h3 style={{ color: C.ink, fontSize: 17, fontWeight: 700 }}>{title}</h3>
          {note && (
            <p style={{ color: C.ink3, fontSize: 13, lineHeight: 1.6, marginTop: 3 }}>{note}</p>
          )}
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );

  const canSubmit = Boolean(s.scenario && s.futureResidence);

  return (
    <div className="space-y-5">
      <div
        style={{ background: C.accBg, borderColor: C.acc }}
        className="border-l-4 rounded-r-md px-4 py-3"
      >
        <p style={{ color: C.ink, fontSize: 15, lineHeight: 1.75 }}>
          住まい・荷物・家財・移動・管理・生活を整理し、
          <b style={{ color: C.acc }}>何を先に決め、どの事業者へ何を伝えるか</b>を試作します。
          必須項目は「今回の状況」と「今後の住まい」の2つです。
        </p>
      </div>

      <Group
        icon={<Users size={20} />}
        title="今回、どのような暮らしの変化を考えていますか"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.entries(SCENARIO_LABELS).map(([key, label]) => (
            <Choice
              key={key}
              active={s.scenario === key}
              onClick={() => set({ scenario: key })}
            >
              {label}
            </Choice>
          ))}
        </div>
      </Group>

      <Group icon={<Home size={20} />} title="住まい">
        <p style={{ color: C.ink2, fontSize: 14, fontWeight: 700 }}>現在の住まい</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.entries(CURRENT_HOME_LABELS).map(([key, label]) => (
            <Choice
              key={key}
              active={s.currentHome === key}
              onClick={() => setCurrentHome(key)}
            >
              {label}
            </Choice>
          ))}
        </div>

        <p style={{ color: C.ink2, fontSize: 14, fontWeight: 700, paddingTop: 4 }}>
          今後の住まい
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.entries(RESIDENCE_LABELS).map(([key, label]) => (
            <Choice
              key={key}
              active={s.futureResidence === key}
              onClick={() => setFutureResidence(key)}
            >
              {label}
            </Choice>
          ))}
        </div>

        {IS_OWNER.has(s.currentHome) && (
          <>
            <p style={{ color: C.ink2, fontSize: 14, fontWeight: 700, paddingTop: 4 }}>
              現在の持ち家をどう扱いますか
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.entries(OWNER_PLAN_LABELS).map(([key, label]) => (
                <Choice
                  key={key}
                  active={s.ownerPlan === key}
                  onClick={() => set({ ownerPlan: key })}
                >
                  {label}
                </Choice>
              ))}
            </div>
          </>
        )}

        {IS_MOVING.has(s.futureResidence) && (
          <>
            <p style={{ color: C.ink2, fontSize: 14, fontWeight: 700, paddingTop: 4 }}>
              移転先
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Choice
                active={s.destinationKnown === true}
                onClick={() => set({ destinationKnown: true })}
              >
                移転先は決まっている
              </Choice>
              <Choice
                active={s.destinationKnown === false}
                onClick={() => set({ destinationKnown: false })}
              >
                移転先はこれから探す
              </Choice>
            </div>

            <p style={{ color: C.ink2, fontSize: 14, fontWeight: 700, paddingTop: 4 }}>
              いつ頃までに移りたいですか
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ["m1", "1か月以内"],
                ["m3", "3か月以内"],
                ["m6", "半年以内"],
                ["later", "それより先"],
              ].map(([key, label]) => (
                <Choice
                  key={key}
                  active={s.moveWindow === key}
                  onClick={() => set({ moveWindow: key })}
                >
                  {label}
                </Choice>
              ))}
            </div>
          </>
        )}
      </Group>

      <Group
        icon={<Box size={20} />}
        title="荷物"
        note="誰の物か、残すか、保管するかを事業者へ依頼する前に整理します。"
      >
        <Check
          on={s.belongings.take}
          label="自分が持ち出す荷物を整理したい"
          onClick={() => setNested("belongings", "take", !s.belongings.take)}
        />
        <Check
          on={s.belongings.shared}
          label="共有物・どちらが持つか未定の物がある"
          onClick={() => setNested("belongings", "shared", !s.belongings.shared)}
        />
        <Check
          on={s.belongings.memories}
          label="思い出品・形見など、処分を急ぎたくない物がある"
          onClick={() => setNested("belongings", "memories", !s.belongings.memories)}
        />
        <Check
          on={s.belongings.sell}
          label="買取査定に出したい物がある"
          onClick={() => setNested("belongings", "sell", !s.belongings.sell)}
        />
        <Check
          on={s.belongings.dispose}
          label="処分したい物がある"
          onClick={() => setNested("belongings", "dispose", !s.belongings.dispose)}
        />
        <Check
          on={s.belongings.storage}
          label="一時的または長期に保管したい物がある"
          onClick={() => setNested("belongings", "storage", !s.belongings.storage)}
        />
      </Group>

      <Group icon={<Box size={20} />} title="家財">
        <Check
          on={s.furnishings.large}
          label="大型家具・家電があり、搬出経路や採寸の確認が必要"
          onClick={() => setNested("furnishings", "large", !s.furnishings.large)}
        />
        <Check
          on={s.furnishings.appliances}
          label="家電を残す・運ぶ・買い替える判断が必要"
          onClick={() => setNested("furnishings", "appliances", !s.furnishings.appliances)}
        />
        <Check
          on={s.furnishings.cleaning}
          label="清掃を依頼したい"
          onClick={() => setNested("furnishings", "cleaning", !s.furnishings.cleaning)}
        />
        <Check
          on={s.furnishings.restore}
          label="原状回復や修繕が必要そう"
          onClick={() => setNested("furnishings", "restore", !s.furnishings.restore)}
        />
      </Group>

      {IS_MOVING.has(s.futureResidence) && (
        <Group icon={<ArrowRight size={20} />} title="移動">
          <Check
            on={s.movement.multipleDestinations}
            label="荷物を複数の場所へ運ぶ必要がある"
            onClick={() =>
              setNested(
                "movement",
                "multipleDestinations",
                !s.movement.multipleDestinations
              )
            }
          />
          <Check
            on={s.movement.accessConstraints}
            label="駐車・階段・エレベーターなど搬出入条件に不安がある"
            onClick={() =>
              setNested("movement", "accessConstraints", !s.movement.accessConstraints)
            }
          />
          <Check
            on={s.movement.longDistance}
            label="遠距離の移動になる"
            onClick={() =>
              setNested("movement", "longDistance", !s.movement.longDistance)
            }
          />
        </Group>
      )}

      <Group
        icon={<FileText size={20} />}
        title="管理"
        note="家をすぐに手放さない場合や、本人以外が整理を支える場合の項目です。"
      >
        <Check
          on={s.management.keys}
          label="鍵の保管者・受け渡し方法を決めたい"
          onClick={() => setNested("management", "keys", !s.management.keys)}
        />
        <Check
          on={s.management.mail}
          label="郵便物の転送・受取方法を決めたい"
          onClick={() => setNested("management", "mail", !s.management.mail)}
        />
        <Check
          on={s.management.fixedCosts}
          label="管理費・保険・固定費の支払担当を整理したい"
          onClick={() =>
            setNested("management", "fixedCosts", !s.management.fixedCosts)
          }
        />
        <Check
          on={s.management.vacancy}
          label="空室中の巡回・換気・通水が必要"
          onClick={() => setNested("management", "vacancy", !s.management.vacancy)}
        />
        <Check
          on={s.management.repair}
          label="修繕の優先順位や見積条件を整理したい"
          onClick={() => setNested("management", "repair", !s.management.repair)}
        />
      </Group>

      <Group icon={<Sparkles size={20} />} title="新しい生活の立ち上げ">
        <Check
          on={s.life.utilities}
          label="電気・ガス・水道・通信の開始や変更が必要"
          onClick={() => setNested("life", "utilities", !s.life.utilities)}
        />
        <Check
          on={s.life.address}
          label="住所・郵便・各種登録変更を整理したい"
          onClick={() => setNested("life", "address", !s.life.address)}
        />
        <Check
          on={s.life.furniture}
          label="新生活に必要な家具・家電を準備したい"
          onClick={() => setNested("life", "furniture", !s.life.furniture)}
        />
        <Check
          on={s.life.dailyRoute}
          label="通院・買物・交通など日常生活の動線を確認したい"
          onClick={() => setNested("life", "dailyRoute", !s.life.dailyRoute)}
        />
        <Check
          on={s.life.budget}
          label="予算上限と初期費用を整理したい"
          onClick={() => setNested("life", "budget", !s.life.budget)}
        />
        <Check
          on={s.life.familyMemo}
          label="家族・親族への説明用メモが必要"
          onClick={() => setNested("life", "familyMemo", !s.life.familyMemo)}
        />
      </Group>

      <Group
        icon={<Users size={20} />}
        title="専門的な確認が必要そうなこと"
        note="本MVPは判断を行わず、確認すべき論点と相談先カテゴリだけを整理します。"
      >
        <Check
          on={s.checks.realEstate}
          label="不動産の名義・共有・住宅ローン"
          onClick={() => setNested("checks", "realEstate", !s.checks.realEstate)}
        />
        <Check
          on={s.checks.legal}
          label="離婚・財産分与などの法律上の判断"
          onClick={() => setNested("checks", "legal", !s.checks.legal)}
        />
        <Check
          on={s.checks.finance}
          label="年金・保険・税・家計"
          onClick={() => setNested("checks", "finance", !s.checks.finance)}
        />
        <Check
          on={s.checks.support}
          label="心理面・生活面の相談先"
          onClick={() => setNested("checks", "support", !s.checks.support)}
        />
      </Group>

      <Group icon={<AlertTriangle size={20} />} title="安全・緊急性">
        <Check
          on={s.safetyRisk}
          label="身の危険があり、緊急に避難する必要がある"
          onClick={() => set({ safetyRisk: !s.safetyRisk })}
        />
        <Check
          on={s.housingUrgent}
          label="住まいを失う切迫した事情がある"
          onClick={() => set({ housingUrgent: !s.housingUrgent })}
        />
        <Check
          on={s.noSupport}
          label="近くに頼れる人や連絡できる人がいない"
          onClick={() => set({ noSupport: !s.noSupport })}
        />
      </Group>

      {!canSubmit && (
        <p style={{ color: C.flag, fontSize: 14, lineHeight: 1.6 }}>
          「今回の暮らしの変化」と「今後の住まい」を選ぶと、整理結果を作成できます。
        </p>
      )}

      <button
        type="button"
        disabled={!canSubmit}
        onClick={onSubmit}
        style={{
          background: canSubmit ? C.acc : C.hair,
          fontSize: 18,
          fontWeight: 700,
          cursor: canSubmit ? "pointer" : "not-allowed",
        }}
        className="w-full rounded-lg py-4 text-white flex items-center justify-center gap-2 active:opacity-90"
      >
        整理結果をつくる <ArrowRight size={20} />
      </button>
    </div>
  );
}

/* ============================================================
   実行計画
   ============================================================ */
function TaskCard({ task, reason }) {
  return (
    <div style={{ borderColor: C.hair, background: C.card }} className="border rounded-md p-4">
      <div className="flex items-start justify-between gap-3 mb-2">
        <h4 style={{ color: C.ink, fontSize: 16, fontWeight: 700, lineHeight: 1.5 }}>
          {task.title}
        </h4>
        <CatTag cat={task.cat} />
      </div>
      <div
        style={{ color: C.ink2, fontSize: 14, lineHeight: 1.7 }}
        className="flex items-start gap-2"
      >
        <Network size={15} style={{ color: C.ink3, marginTop: 4, flexShrink: 0 }} />
        <span>{reason}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3">
        {task.dur > 0 && (
          <span style={{ color: C.ink3, fontSize: 13 }} className="flex items-center gap-1">
            <Clock size={13} /> 目安 約{task.dur}日
          </span>
        )}
        {task.vendor && (
          <span style={{ color: C.acc, fontSize: 13, fontWeight: 500 }}>
            必要になり得る業種：{task.vendor}
          </span>
        )}
        {task.consult && (
          <span
            style={{ color: C.data, fontSize: 13, fontWeight: 500 }}
            className="flex items-center gap-1"
          >
            <Users size={13} /> 確認先：{task.consult}
          </span>
        )}
      </div>
    </div>
  );
}

function TimelineView({ plan }) {
  const labels = ["最初の1週間", "1か月まで", "3か月まで"];
  const subs = ["先に決めること", "条件をそろえて進めること", "実行と仕上げ"];

  return (
    <div className="space-y-6">
      {plan.active.some(task => task.urgent) && (
        <div
          style={{ background: C.flagBg, borderColor: C.flag }}
          className="border rounded-md px-4 py-4 flex items-start gap-3"
        >
          <AlertTriangle
            size={22}
            style={{ color: C.flag, flexShrink: 0, marginTop: 2 }}
          />
          <div>
            <p style={{ color: C.flag, fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
              生活再編の工程より、安全確保を優先してください
            </p>
            <p style={{ color: C.ink, fontSize: 14, lineHeight: 1.75 }}>
              身の危険がある場合は110番、住まいを失う切迫した事情がある場合は、
              自治体の相談窓口等へ早めに連絡してください。本MVPは緊急支援を代替しません。
            </p>
          </div>
        </div>
      )}

      <div
        style={{ background: C.dataBg, borderColor: C.data }}
        className="border-l-4 rounded-r-md px-4 py-3"
      >
        <p style={{ color: C.ink, fontSize: 15, lineHeight: 1.75 }}>
          <b>{plan.active.length}件</b>の作業候補を、登録済みの
          <b style={{ color: C.data }}>前後関係に沿って</b>並べました。
          実際の期限・契約・事業者の空き状況は、個別確認が必要です。
        </p>
      </div>

      {plan.warnings.map(warning => (
        <div
          key={warning}
          style={{ background: C.amberBg, borderColor: C.amber }}
          className="border rounded-md px-4 py-3 flex items-start gap-3"
        >
          <AlertTriangle
            size={19}
            style={{ color: C.amber, flexShrink: 0, marginTop: 3 }}
          />
          <p style={{ color: C.ink, fontSize: 14, lineHeight: 1.7 }}>{warning}</p>
        </div>
      ))}

      {plan.overflow && (
        <div
          style={{ background: C.flagBg, borderColor: C.flag }}
          className="border rounded-md px-4 py-3 flex items-start gap-3"
        >
          <AlertTriangle
            size={20}
            style={{ color: C.flag, flexShrink: 0, marginTop: 2 }}
          />
          <p style={{ color: C.ink, fontSize: 14, lineHeight: 1.7 }}>
            入力した希望時期に対し、登録済み工程では移転まで
            <b style={{ color: C.flag }}>最短でも約{plan.criticalFinish}日</b>かかる計算です。
            早期着手または時期の見直しが必要です。
          </p>
        </div>
      )}

      {plan.buckets.map((bucket, index) =>
        bucket.length === 0 ? null : (
          <section key={labels[index]}>
            <div className="flex items-baseline gap-3 mb-3">
              <h3 style={{ color: C.ink, fontSize: 20, fontWeight: 700 }}>
                {labels[index]}
              </h3>
              <span style={{ color: C.ink3, fontSize: 13 }}>{subs[index]}</span>
            </div>
            <div className="space-y-3 pl-4" style={{ borderLeft: `2px solid ${C.hair}` }}>
              {bucket.map(task => (
                <TaskCard key={task.id} task={task} reason={plan.reason[task.id]} />
              ))}
            </div>
          </section>
        )
      )}
    </div>
  );
}

/* ============================================================
   依頼準備・不足情報
   ============================================================ */
function PreparationView({ plan }) {
  return (
    <div className="space-y-5">
      <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
        <h3 style={{ color: C.ink, fontSize: 18, fontWeight: 700, marginBottom: 12 }}>
          6領域の整理状況
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {Object.entries(plan.domainCounts).map(([domain, count]) => (
            <div
              key={domain}
              style={{ background: count > 0 ? C.accBg : C.paper, borderColor: C.hair }}
              className="border rounded-md px-4 py-3"
            >
              <p style={{ color: C.ink2, fontSize: 13 }}>{domain}</p>
              <p style={{ color: count > 0 ? C.acc : C.ink3, fontSize: 20, fontWeight: 800 }}>
                {count}件
              </p>
            </div>
          ))}
        </div>
      </section>

      <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
        <h3 style={{ color: C.ink, fontSize: 18, fontWeight: 700, marginBottom: 10 }}>
          現時点で不足している情報
        </h3>
        <InfoList
          items={plan.missing}
          emptyText="主要な前提情報は入力されています。個別の契約内容や金額は別途確認が必要です。"
        />
      </section>

      <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
        <h3 style={{ color: C.ink, fontSize: 18, fontWeight: 700, marginBottom: 10 }}>
          必要になり得る生活事業者
        </h3>
        <InfoList
          items={plan.vendors}
          emptyText="現在の入力では、生活事業者への見積依頼はまだ判定されていません。"
        />
      </section>

      <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
        <h3 style={{ color: C.ink, fontSize: 18, fontWeight: 700, marginBottom: 10 }}>
          見積・相談前にそろえる条件
        </h3>
        <InfoList
          items={plan.requirements}
          emptyText="現在の入力では、追加の見積条件はありません。"
        />
      </section>

      {plan.consults.length > 0 && (
        <section style={{ borderColor: C.hair }} className="border rounded-lg p-5 bg-white">
          <h3 style={{ color: C.ink, fontSize: 18, fontWeight: 700, marginBottom: 10 }}>
            専門的な確認先の候補
          </h3>
          <InfoList items={plan.consults} emptyText="" />
          <p style={{ color: C.ink3, fontSize: 12, lineHeight: 1.7, marginTop: 12 }}>
            本MVPは相談先の適否、法的判断、契約判断を行いません。表示は確認先カテゴリの例です。
          </p>
        </section>
      )}

      <section
        style={{ background: C.dataBg, borderColor: C.data }}
        className="border rounded-lg p-5"
      >
        <h3 style={{ color: C.ink, fontSize: 18, fontWeight: 700, marginBottom: 8 }}>
          家族・事業者へ共有する整理メモ
        </h3>
        <p style={{ color: C.ink2, fontSize: 14, lineHeight: 1.8 }}>
          {plan.shareMemo || "共有メモを作るには、今回の状況と住まいを入力してください。"}
        </p>
      </section>
    </div>
  );
}

/* ============================================================
   順序の根拠（依存マップ＝DAG）
   ============================================================ */
function DagView({ plan }) {
  const { active, prereqOf, layer } = plan;
  const maxLayer = Math.max(0, ...active.map(task => layer[task.id]));
  const columns = Array.from({ length: maxLayer + 1 }, () => []);
  active.forEach(task => columns[layer[task.id]].push(task));
  columns.forEach(column => column.sort((a, b) => a.title.localeCompare(b.title, "ja")));

  const columnWidth = 205;
  const rowHeight = 66;
  const paddingX = 16;
  const paddingY = 24;
  const nodeWidth = 174;
  const nodeHeight = 46;
  const width = paddingX * 2 + maxLayer * columnWidth + nodeWidth;
  const maxRows = Math.max(...columns.map(column => column.length), 1);
  const height = paddingY * 2 + (maxRows - 1) * rowHeight + nodeHeight;

  const position = {};
  columns.forEach((column, columnIndex) => {
    const columnHeight = (column.length - 1) * rowHeight;
    const offset = (height - paddingY * 2 - columnHeight) / 2;
    column.forEach((task, rowIndex) => {
      position[task.id] = {
        x: paddingX + columnIndex * columnWidth,
        y: paddingY + offset + rowIndex * rowHeight,
      };
    });
  });

  const categoryColor = cat => {
    if (["荷物", "生活"].includes(cat)) return C.acc;
    if (["家財"].includes(cat)) return C.amber;
    if (["管理", "安全"].includes(cat)) return C.flag;
    return C.data;
  };

  return (
    <div className="space-y-4">
      <div
        style={{ background: C.dataBg, borderColor: C.data }}
        className="border-l-4 rounded-r-md px-4 py-3"
      >
        <p style={{ color: C.ink, fontSize: 15, lineHeight: 1.75 }}>
          矢印の元になる作業を終えてから、次の作業へ進むという
          <b style={{ color: C.data }}>登録済み依存関係</b>を可視化しています。
          左側ほど早く着手する工程です。
        </p>
      </div>

      <div
        style={{ borderColor: C.hair, background: C.card }}
        className="border rounded-lg p-2 overflow-x-auto"
      >
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ minWidth: width }}>
          <defs>
            <marker
              id="arrowhead"
              markerWidth="9"
              markerHeight="9"
              refX="7"
              refY="3"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,0 L7,3 L0,6 Z" fill={C.ink3} />
            </marker>
          </defs>

          {active.flatMap(task =>
            prereqOf[task.id].map(prereqId => {
              const from = position[prereqId];
              const to = position[task.id];
              if (!from || !to) return null;
              const x1 = from.x + nodeWidth;
              const y1 = from.y + nodeHeight / 2;
              const x2 = to.x;
              const y2 = to.y + nodeHeight / 2;
              const middleX = (x1 + x2) / 2;

              return (
                <path
                  key={`${prereqId}-${task.id}`}
                  d={`M${x1},${y1} C${middleX},${y1} ${middleX},${y2} ${x2 - 2},${y2}`}
                  fill="none"
                  stroke={C.ink3}
                  strokeWidth="1.4"
                  markerEnd="url(#arrowhead)"
                  opacity="0.7"
                />
              );
            })
          )}

          {active.map(task => {
            const point = position[task.id];
            const color = categoryColor(task.cat);
            const label = task.title.length > 12 ? `${task.title.slice(0, 11)}…` : task.title;

            return (
              <g key={task.id}>
                <rect
                  x={point.x}
                  y={point.y}
                  width={nodeWidth}
                  height={nodeHeight}
                  rx="4"
                  fill="#fff"
                  stroke={color}
                  strokeWidth="1.5"
                />
                <rect x={point.x} y={point.y} width="4" height={nodeHeight} fill={color} />
                <text
                  x={point.x + 14}
                  y={point.y + nodeHeight / 2 + 5}
                  fontFamily={FONT}
                  fontSize="12.5"
                  fontWeight="600"
                  fill={C.ink}
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <p style={{ color: C.ink3, fontSize: 12, fontStyle: "italic", lineHeight: 1.7 }}>
        固定タスクカタログと依存関係DAGから最早開始日を算出しています。
        個別案件での正しさを保証するものではなく、今後、実行結果と事業者確認を基に改善します。
      </p>
    </div>
  );
}

/* ============================================================
   ルート
   ============================================================ */
const INIT = {
  scenario: "",
  futureResidence: "",
  currentHome: "",
  ownerPlan: "",
  destinationKnown: null,
  moveWindow: "",
  belongings: {
    take: false,
    shared: false,
    memories: false,
    sell: false,
    dispose: false,
    storage: false,
  },
  furnishings: {
    large: false,
    appliances: false,
    cleaning: false,
    restore: false,
  },
  movement: {
    multipleDestinations: false,
    accessConstraints: false,
    longDistance: false,
  },
  management: {
    keys: false,
    mail: false,
    fixedCosts: false,
    vacancy: false,
    repair: false,
  },
  life: {
    utilities: false,
    address: false,
    furniture: false,
    dailyRoute: false,
    budget: false,
    familyMemo: false,
  },
  checks: {
    realEstate: false,
    legal: false,
    finance: false,
    support: false,
  },
  safetyRisk: false,
  housingUrgent: false,
  noSupport: false,
};

export default function FamReOps({ _initStage = "input", _initTab = "timeline" } = {}) {
  const [stage, setStage] = useState(_initStage);
  const [tab, setTab] = useState(_initTab);
  const [situation, setSituation] = useState(INIT);
  const plan = useMemo(() => generatePlan(situation), [situation]);

  return (
    <div
      style={{ background: C.paper, fontFamily: FONT, color: C.ink }}
      className="min-h-screen w-full"
    >
      <header
        style={{ borderColor: C.hair, background: C.card }}
        className="border-b sticky top-0 z-10"
      >
        <div className="max-w-4xl mx-auto px-5 py-3 flex items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span
                style={{ color: C.acc, fontSize: 20, fontWeight: 800, letterSpacing: "-0.01em" }}
              >
                暮らし再編コンシェルジュ
              </span>
              <span style={{ color: C.ink3, fontSize: 12 }}>FamReOps MVP</span>
            </div>
            <p style={{ color: C.ink3, fontSize: 11, marginTop: 2 }}>
              かわさき起業家オーディション応募用・試作版
            </p>
          </div>

          {stage === "result" && (
            <button
              type="button"
              onClick={() => setStage("input")}
              style={{ color: C.ink2, borderColor: C.hair, fontSize: 14, padding: "6px 12px" }}
              className="border rounded-md flex items-center gap-1 active:opacity-80 shrink-0"
            >
              <ChevronLeft size={15} /> 入力を直す
            </button>
          )}
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-5 py-6">
        {stage === "input" && (
          <>
            <h1 style={{ color: C.ink, fontSize: 25, fontWeight: 700, marginBottom: 5 }}>
              住み替え・荷物・家財の「次にやること」を整理します
            </h1>
            <p style={{ color: C.ink2, fontSize: 15, marginBottom: 24, lineHeight: 1.75 }}>
              引越しや不動産、保管、清掃などを依頼する前に、
              <b>何を決め、どの条件をそろえ、どの順番で進めるか</b>を確認する試作版です。
            </p>
            <InputView
              value={situation}
              onChange={setSituation}
              onSubmit={() => {
                setStage("result");
                setTab("timeline");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          </>
        )}

        {stage === "result" && (
          <>
            <section
              style={{ borderColor: C.hair, background: C.card }}
              className="border rounded-lg p-5 mb-5"
            >
              <p style={{ color: C.ink3, fontSize: 12, marginBottom: 5 }}>今回の整理結果</p>
              <h1 style={{ color: C.ink, fontSize: 21, fontWeight: 700, lineHeight: 1.5 }}>
                {SCENARIO_LABELS[situation.scenario]}
              </h1>
              <p style={{ color: C.ink2, fontSize: 14, lineHeight: 1.7, marginTop: 4 }}>
                今後の住まい：{RESIDENCE_LABELS[situation.futureResidence]}
              </p>

              <div className="grid grid-cols-3 gap-3 mt-4">
                {[
                  ["作業候補", `${plan.active.length}件`],
                  ["生活事業者", `${plan.vendors.length}業種`],
                  ["不足情報", `${plan.missing.length}項目`],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    style={{ background: C.paper, borderColor: C.hair }}
                    className="border rounded-md px-3 py-3 text-center"
                  >
                    <p style={{ color: C.ink3, fontSize: 12 }}>{label}</p>
                    <p style={{ color: C.ink, fontSize: 19, fontWeight: 800 }}>{value}</p>
                  </div>
                ))}
              </div>
            </section>

            <div className="flex flex-wrap gap-2 mb-5">
              {[
                ["timeline", "実行計画", <ClipboardList size={16} key="timeline-icon" />],
                ["prepare", "依頼準備", <FileText size={16} key="prepare-icon" />],
                ["dag", "順序の根拠", <Network size={16} key="dag-icon" />],
              ].map(([key, label, icon]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => setTab(key)}
                  style={{
                    background: tab === key ? C.ink : "#fff",
                    color: tab === key ? "#fff" : C.ink2,
                    borderColor: tab === key ? C.ink : C.hair,
                    fontSize: 14,
                    fontWeight: 500,
                  }}
                  className="border rounded-md px-4 py-2 flex items-center gap-2 transition-colors"
                >
                  {icon}
                  {label}
                </button>
              ))}
            </div>

            {tab === "timeline" && <TimelineView plan={plan} />}
            {tab === "prepare" && <PreparationView plan={plan} />}
            {tab === "dag" && <DagView plan={plan} />}

            <footer
              style={{ color: C.ink3, borderColor: C.hair, fontSize: 12, lineHeight: 1.8 }}
              className="border-t mt-8 pt-4"
            >
              暮らし再編コンシェルジュ｜FamReOps MVP — 構造化入力と固定ルール、
              依存関係DAGにより作業候補と順序を表示する試作版です。
              見積取得、予約、事業者の品質評価、個別伴走は未実装です。
              <br />
              ※ 法律・契約・医療・心理・安全上の判断を行いません。
              緊急時や専門的判断が必要な場合は、公的窓口または有資格の専門家へご相談ください。
            </footer>
          </>
        )}
      </main>
    </div>
  );
}

export {
  C,
  DagView,
  FONT,
  INIT,
  InputView,
  PreparationView,
  TimelineView,
  generatePlan,
};