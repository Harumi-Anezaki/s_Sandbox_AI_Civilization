/** 調整用の数値。世界の速さと厳しさは、すべてここで変える。 */

// ---- 時間 ----
export const TICK_MS = 100;
/** 昼（6時〜20時）の長さ。実時間の秒 */
export const DAY_SECONDS = 240;
/** みんなが眠ってから、朝が来るまで。村の集まりは、この前に開く */
export const NIGHT_MIN_SECONDS = 20;
export const WAKE_MINUTE = 6 * 60;
export const SLEEP_MINUTE = 20 * 60;
/** 設定に何を書いても、これより長くは続かない */
export const MAX_DAYS_LIMIT = 100;
export const EXTEND_DAYS = 5;

// ---- 体 ----
export const WALK_SPEED = 62;
export const HUNGER_PER_DAY = 96;
export const HUNGER_NIGHT = 16;
/** たき火に、1人が一晩で使う木材 */
export const WOOD_PER_NIGHT = 3;
/** たき火の木材が足りなかった夜に、余分に増える空腹 */
export const HUNGER_COLD_NIGHT = 10;
export const EAT_AT = 50;
export const EAT_UNTIL = 25;
export const FOOD_VALUE = 27;
/** これ以上空腹だと、歩く速さと作業の速さが半分になる */
export const FAINT_HUNGER = 80;

// ---- 資源 ----
export const STOCK_MAX = { food: 40, wood: 40 } as const;
export const STOCK_START = { food: 30, wood: 32 } as const;
export const REGROW_PER_DAY = { food: 30, wood: 23 } as const;
/** 食料危機の間、畑が育つ割合と、起こした日から続く日数 */
export const CRISIS_REGROW = 0.1;
export const CRISIS_DAYS = 2;
/** 1つ採るのにかかる秒数（得意な職業はこれより速い） */
export const GATHER_SECONDS = 9;
export const GATHER_BATCH = 3;
export const CARRY_MAX = 8;
export const MARKET_START = { food: 10, wood: 10, stardust: 0 } as const;
export const MARKET_BASE = 10;
export const PILE_AMOUNT = 6;

// ---- 出会いと会話 ----
export const VISION = 170;
export const TALK_DISTANCE = 48;
/** LLM の返事を待つ限界。過ぎたら定型の会話に切り替える */
export const TALK_WAIT_SECONDS = 45;
export const PAIR_COOLDOWN_SECONDS = 100;
export const TALK_COOLDOWN_SECONDS = 28;

// ---- 村の集まりと掟 ----
/** 日が暮れるまでの残りがこの秒数になったら、集まりの台本を頼む。夜になってから待たせないため */
export const COUNCIL_NOTICE_SECONDS = 55;
/** 全員がたき火に集まった後で、台本を待つ限界 */
export const COUNCIL_WAIT_SECONDS = 12;
/** 最後の人が票を入れてから、結果が決まるまでの間 */
export const COUNCIL_RESULT_SECONDS = 2.5;
/** 掟ごとに選べる数。ゆるい方から並べる */
export const LAW_LEVELS = { reserve: [1, 2], limit: [6, 4], rate: [1, 2], ration: [1, 2] } as const;
/** 掟で出す時も、手元にこれだけの食料は残す */
export const RESERVE_KEEP = 3;
export const GRANARY_MAX = 20;

// ---- 記憶 ----
export const MEMORY_PER_DAY = 30;
export const DAY_DIGEST_CHARS = 120;
export const LONG_DIGEST_CHARS = 200;
/** 1日の要約がこの数たまったら「これまでの要約」にまとめる */
export const DAYS_PER_LONG_DIGEST = 5;
export const VIVID_IMPORTANCE = 8;
export const VIVID_DAYS = 3;
export const THOUGHTS_KEPT = 30;

// ---- LLM に渡す長さ ----
/**
 * 入力の上限（文字数）。日本語は多くても1文字1トークンほどなので、
 * 2,800 文字に収めれば、出力 600 と合わせても 4,096 トークンに入る。
 */
export const PROMPT_MAX_CHARS = 2800;
export const NOTICE_MAX_CHARS = 80;
export const NOTICES_KEPT = 5;
