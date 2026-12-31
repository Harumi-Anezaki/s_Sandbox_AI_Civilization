"""README のデモ GIF を録画する時の操作手順（AI エージェントの録画スキルが読む）

LLM は使わず（LLM_PROVIDER=off）、ルールベースの代役だけで動かす。
セーブデータは一時フォルダに作るので、手元の世界には触れない。
"""
import tempfile

PORT = "18781"
SERVER = ["node", "--disable-warning=ExperimentalWarning", "src/server/main.ts"]
URL = f"http://127.0.0.1:{PORT}/"
ENV = {
    "PORT": PORT,
    "LLM_PROVIDER": "off",
    "DATA_DIR": tempfile.mkdtemp(prefix="readme_demo_village_"),
}
SIZE = (1000, 640)
END_HOLD = 1.0
ALT = {
    "README.md": "Demo: posting a rumor, dropping stardust, and watching the villagers walk and talk",
    "README.ja.md": "噂を掲示板に貼り、星のかけらを降らせて、村人が歩いて話す様子を眺めるデモ",
    "README.zh-CN.md": "演示：张贴传闻、撒下星之碎片，观看村民行走和交谈",
}


def prepare(demo):
    demo.wait(9)
    # カメラが動くと GIF が大きくなるので、島全体に固定する
    demo.page.evaluate("document.querySelector('#camera').click()")


def run(demo):
    demo.wait(0.3)
    demo.click("#rumor-open", after=0.2)
    demo.type("#rumor-text", "市場が値上がりするらしい", after=0.1)
    demo.click("#rumor button[type=submit]", after=1)
    demo.click("#stardust", after=2)
    demo.click("#people [data-id=sora]", after=1)
