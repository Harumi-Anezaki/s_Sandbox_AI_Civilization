# AGENTS.md

AIエージェントおよび開発者向けのプロジェクト共通規約です。コードやドキュメントを変更する前に、本ファイルと `docs/` 配下を必ず確認してください。

---

## 1. Project Core（地図と絶対制約）

### プロジェクト概要
- **名称**: `s_Sandbox_AI_Civilization`（画面表示名: `箱庭文明`、npm パッケージ名: `sandbox-ai-civilization`）
- **種別**: `standard`（ローカル LLM で考えて話す5人のキャラを眺める、2D の仮想文明シミュレータ）
- **技術スタック**: TypeScript（`strict: true`）。画面は Vite + Canvas 2D、サーバーは Node.js 24（TypeScript を直接実行）+ 内蔵の `node:sqlite`。実行時の依存パッケージはなし
- **外部通信**: 既定は、同じ PC の LM Studio / Ollama（OpenAI 互換 API）だけ。利用者が `LLM_PROVIDER=claude` を選んだ時だけ、Claude Code の CLI を通して Anthropic に送る。LLM がなくても、ルールベースだけで動く

### ディレクトリ構成
```text
.
├── .env.example                 # 設定の見本（.env にコピーして使う。.env は Git に入れない）
├── AGENTS.md                    # 本ファイル（地図・絶対制約・実装規約）
├── index.html                   # 画面の骨組み
├── vite.config.ts               # 画面のビルドと、開発時の /api の中継
├── docs/
│   ├── demo/                    # README の操作デモを録画するシナリオ
│   ├── images/                  # README に載せる操作デモの GIF
│   ├── SPEC.md                  # 実装済みの機能・画面・データの正本
│   ├── DECISIONS.md             # 設計判断・Non-Goals・バックログ
│   └── VERIFY.md                # 変更後の確認手順
├── README.md / README.ja.md / README.zh-CN.md  # 英・日・中の3言語同期 README
├── scripts/
│   ├── dev.mjs                  # npm run dev（サーバーと Vite をまとめて起動）
│   └── lmstudio.mjs             # npm run llm:start / llm:stop（空きメモリを確かめて読み込む）
├── src/
│   ├── shared/                  # 画面とサーバーの両方が使う型・呼び名・マップ・数値
│   │   ├── balance.ts           # 世界の速さと厳しさ。調整用の数値はすべてここ
│   │   ├── map.ts               # エリアの位置と、場所の呼び方
│   │   ├── protocol.ts          # 画面とサーバーがやり取りするデータの型
│   │   ├── types.ts / labels.ts # 共通の型 / 日本語の呼び名
│   ├── server/
│   │   ├── main.ts              # 起動と終了
│   │   ├── session.ts           # 1つのセーブデータを開いてから閉じるまで
│   │   ├── api.ts / config.ts   # 画面との通信 / 環境変数の読み取り
│   │   ├── sim/                 # ゲーム本体。LLM を知らない。待たない
│   │   │   ├── loop.ts          # 毎秒10回の刻み・一時停止・最大日数
│   │   │   ├── step.ts          # 世界を1刻み進める入り口（stepWorld）
│   │   │   ├── planner.ts       # 代役（ルールベースの目標決定）
│   │   │   ├── activities.ts / movement.ts / market.ts    # 行動 / 移動 / 市場
│   │   │   ├── encounters.ts / talks.ts / god-events.ts   # 出会い / 会話の進行 / 神視点の出来事
│   │   │   ├── council.ts / laws.ts                       # 夜の集まりの進行 / 村の掟の効き目
│   │   │   └── state.ts / world.ts                        # 状態の型 / 新しい世界と初期キャラ
│   │   ├── mind/                # sim と llm をつなぐ唯一の場所
│   │   │   ├── director.ts      # いつ頼むかを決め、返事を世界に反映する
│   │   │   ├── evening.ts       # 1日の終わりの依頼（集まりの台本と日記）
│   │   │   ├── prompts.ts / night-prompts.ts / replies.ts  # 昼のプロンプト / 夜のプロンプト / 返事の形と検査
│   │   │   ├── memory.ts / digest.ts        # 記憶の保存と選び出し / 圧縮
│   │   │   └── small-talk.ts / small-council.ts / text.ts  # 定型の会話 / 代役の集まり / 文の整形
│   │   ├── llm/                 # LLM との通信。ゲームを知らない
│   │   │   ├── queue.ts         # 同時実行数・期限・一時停止
│   │   │   ├── client.ts        # OpenAI 互換 API の呼び出し
│   │   │   ├── claude-cli.ts    # Claude Code の CLI を裏で呼ぶ
│   │   │   └── service.ts       # 接続の見張りと、失敗が続いた時の切り離し
│   │   └── store/db.ts          # SQLite（記憶・ログ・世界の状態）
│   └── web/
│       ├── main.ts              # 画面の起動。届いたデータを各部品に渡す
│       ├── connection.ts / theme.ts                   # 通信 / キャラの色
│       ├── style/               # base（変数・書体）/ scene（絵の上の文字）/ hud（まわりの情報）/ sheet（右のパネルと狭い幅）
│       ├── render/              # Canvas への描画。画面の部品（ui）を知らない
│       │   ├── stage.ts         # 1枚の絵にまとめる順番
│       │   ├── camera.ts / cameraman.ts               # カメラの動き / 何を映すか
│       │   ├── daylight.ts / sky.ts / clouds.ts / lights.ts  # 時刻ごとの色 / 空 / 雲 / 灯り
│       │   ├── island.ts / land.ts / yards.ts / pond.ts / water.ts  # 崖 / 地面 / 畑・石畳・床 / 池の形 / 水の動き
│       │   ├── village.ts / crops.ts / models/        # 物の配置 / 作物 / 木や建物の形
│       │   ├── crowd.ts / figure.ts / heads.ts / gear.ts     # 5人の位置 / 体 / 頭 / 持ち物
│       │   ├── particles.ts / stardust.ts             # 花びら・火の粉 / 流れ星
│       │   └── mesh.ts / space.ts                     # 立体を2D の絵に焼く道具 / 座標と色の道具
│       └── ui/                  # HTML の部品
│           ├── tags.ts / subtitle.ts / banner.ts      # 名前と吹き出し / 心の声 / 見出し
│           ├── boxes.ts                               # 上の3つの文字を、重ならないように置く計算
│           ├── status.ts / log.ts / cast.ts           # 日付と LLM の状態 / 村の記録 / 下の5人
│           ├── council.ts                             # 村の掟の一覧 / 集まりの間の提案と票
│           ├── person.ts / memories.ts / portrait.ts  # 右のパネル / 記憶 / 顔の絵
│           └── controls.ts / words.ts / dom.ts        # ボタンとキー / 状態を言葉にする / 部品を作る道具
├── tests/                       # node:test による自動テスト
└── data/                        # セーブデータ world.db（Git に入れない）
```

### 詳細ドキュメント参照先
- **機能・画面・データの仕様**: `docs/SPEC.md`
- **設計判断・Non-Goals（実装しない機能）・バックログ**: `docs/DECISIONS.md`
- **変更後の確認手順**: `docs/VERIFY.md`

### 絶対禁止事項（Guardrails）
1. **秘密情報を直書きしない**: APIキー・トークン・パスワードをソースコード、設定ファイル、ドキュメントに書かない。`.env` から渡す。
2. **個人パスを書かない**: ユーザー名を含む絶対パスなど、特定の PC に固有のパスをリポジトリ内のファイルに書かない。
3. **`.agents/`・`.claude/` を作らない**: 公開クリーン構成を保つ。
4. **Non-Goals を無断で実装しない**: `docs/DECISIONS.md` で非実装と定めた機能は、承認なく追加しない。
5. **PC を固まらせない仕組みを外さない**（Claude の CLI を使う時は、利用枠を使い切らない仕組みでもある。CLI のツール・フックを切る指定も外さない）: LLM の同時実行数の上限2（`MAX_CONCURRENCY`）、1日の呼び出し回数、一時停止、最大日数、画面を閉じた時の自動停止、「読み込み済みのモデルだけを使う」確認。設定で緩められる範囲も広げない。
6. **ゲームループで待たない**: `src/server/sim/` に `await`・通信・ファイルの読み書きを書かない。LLM の返事は `mind/director.ts` が受け取り、次の刻みの最初に反映する。
7. **読み込みの向きを守る**: `sim` は `llm`・`mind` を、`llm` は `sim`・`mind` を読み込まない（テストで検査している）。
8. **LLM の呼び出しには、必ず期限と代役を付ける**: 返事が遅い・壊れている・届かない時も、キャラが止まらないこと。
9. **LLM の返事を信用しない**: 必ず `mind/replies.ts` で検査し、持っていない物の交換や範囲外の数値を世界に入れない。
10. **LLM と利用者の文を HTML として扱わない**: 画面には `textContent` で入れる（`innerHTML` を使わない）。
11. **ドキュメントを同期する**: 利用者に見える変更をした時は、完了前に `docs/SPEC.md` と3言語の README を更新する。

---

## 2. Coding & UI Conventions（実装規約）

### 命名規則
| 対象 | Do（推奨） | Don't（禁止） |
|---|---|---|
| ファイル名 | `kebab-case.ts`（例: `god-events.ts`） | `godEvents.ts`、`god_events.ts` |
| 型・クラス | `PascalCase`（例: `World`, `LlmQueue`） | 小文字始まり |
| 関数・変数 | `camelCase`（例: `stepWorld`） | `snake_case` |
| 定数 | `UPPER_SNAKE_CASE`。世界の調整値は `shared/balance.ts` に集める | 処理の中への数値の直書き |
| クラスの内部状態 | `#name`（JavaScript の private） | `_name`、`private name` |
| CSS クラス・id | `kebab-case` | `camelCase` |
| 環境変数 | `UPPER_SNAKE_CASE`。LLM の設定は `LLM_` で始め、`config.ts` だけで読む | 各ファイルでの `process.env` の直読み |
| SQLite の列 | `snake_case`（コード側の `camelCase` への変換は `store/db.ts` だけで行う） | 変換の分散 |

### TypeScript の書き方
- Node.js が型を取り除いて直接実行するため、**取り除くだけで動く書き方に限る**。`enum`・`namespace`・コンストラクタの引数でのプロパティ宣言は使わない。
- 読み込みは `.ts` の拡張子まで書く（例: `'./state.ts'`）。型だけの読み込みは `import type` にする。
- 実行時の依存パッケージは増やさない。ビルドに含める物（書体など）は `devDependencies` に入れる。必要な時は、理由を `docs/DECISIONS.md` に書いて承認を得る。
- コメントは日本語で、「何をしているか」ではなく「なぜそうしたか」を書く。

### 状態管理の正本
- 世界の状態の正本は、サーバーの `World`（`sim/state.ts`）1つだけ。変更するのは `sim/` の関数だけにする。
- 画面は、毎秒10回届く `Frame` を描くだけで、世界の状態を自分で作らない。画面だけが持ってよいのは、選んでいるキャラ・カメラ・位置の補間・見た目の演出（字幕の順番や花びらなど）。`localStorage` は使わない。
- 記憶・ログ・世界は `store/db.ts` の1つのトランザクションに書きため、`save()` で一緒に確定する。別々に保存しない（記憶と世界が食い違うため）。
- セーブデータの形（`World` や表）を変える時は、古いデータを読めるかを必ず確かめる。

### UI のトーンの基準
- **トーン**: 空に浮かぶ島の村を、映画のように眺める画面。主役は島の絵で、文字は枠で囲まず、空の上に静かに置く。何もしなくても見どころがわかり、くわしい情報は選んだ時だけ出す。
- **配色**: 文字の色は `style/base.css` の `:root` の変数、空と光は `render/daylight.ts`、キャラの色は `theme.ts` に集める。文字の下地は `--sky`（今の空を暗くした色。`main.ts` が書き換える）を使い、固定の色を増やさない。色だけで区別させず、文字や形（帽子など）も添える。
- **書体**: 日付・見出し・心の声は `--display`（Zen Antique）、ほかは `--body`（Zen Kaku Gothic New）。
- **声と心**: 声に出したせりふは吹き出し、考えたことは字幕に出す。混ぜない。
- **文言**: 短い日本語。困った状態の時は、何が起きたかに加えて、次に何をすればよいかを書く。
- **LLM と代役の区別**: 目標・思考ログ・会話・掟の提案・1日の要約には、必ず「LLM」か「ルール」の印を付ける。村のルールは「掟」と呼び、この印と混ぜない。
- **絵**: 画像ファイルを使わず、Canvas の図形で描く。座標は `space.ts` の斜めから見た平面にそろえる。変化の少ない物は使い回し、1枚を16ミリ秒以内で描く。

### ファイル分割の閾値
- 1ファイル **300行目安**。超えそうな時は、`sim/`・`mind/`・`llm/`・`render/`・`ui/` の責務の単位で分ける。
