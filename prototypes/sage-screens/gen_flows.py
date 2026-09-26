"""Generate the two end-to-end flow compositions (Analyse / Exécution) from one template.

Timings are derived from the Japanese voice clips in assets/voice (macOS Kyoko voice).
"""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).parent


def dur(name: str) -> float:
    out = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(ROOT / "assets/voice" / name)]
    )
    return round(float(out), 2)


FLOWS = {
    "10-flow-analyse": {
        "id": "flowAnalyse",
        "request": "« Grand Sage, analyse ce projet. »",
        "ack_audio": "assets/voice/rvc_a_ack.wav",
        "ack_subs": [["了。解析を開始します。", "Compris. Lancement de l'analyse."]],
        "notice_jp": ["解析", "を開始"],
        "notice_en": ["Analysis", "started"],
        "panel_title": "解析中 · ANALYSE EN COURS",
        "badge": "LECTURE SEULE",
        "badge_color": "#7fd8ff",
        "log": [
            ["Glob", "**/*", "42 fichiers", ""],
            ["Read", "package.json", "", ""],
            ["Read", "src/server.ts", "", ""],
            ["Grep", "\"TODO|FIXME\"", "7 résultats", ""],
            ["Read", "src/db/client.ts", "", ""],
            ["Read", "src/config.ts", "⚠ clé API en clair", "warn"],
        ],
        "result_jp": "解析完了。",
        "result_en": "Analysis complete.",
        "chips": ["42 fichiers", "2 risques", "7 TODO", "0 modification"],
        "res_audio": "assets/voice/rvc_a_res.wav",
        "res_subs": [
            ["告。解析が完了しました。", "Avis : analyse terminée."],
            ["ファイル四十二件を確認。", "42 fichiers vérifiés."],
            ["危険要素を二件、検出しました。", "2 risques détectés."],
        ],
    },
    "11-flow-execution": {
        "id": "flowExecution",
        "request": "« Grand Sage, corrige les tests qui échouent. »",
        "ack_audio": "assets/voice/kyoko_e_ack.wav",
        "ack_subs": [["了。実行を開始します。", "Compris. Lancement de l'exécution."]],
        "notice_jp": ["実行", "を開始"],
        "notice_en": ["Execution", "started"],
        "panel_title": "実行中 · EXÉCUTION",
        "badge": "MODIFICATION AUTORISÉE",
        "badge_color": "#ffb45f",
        "log": [
            ["Bash", "npm test", "✗ 3 échecs", "bad"],
            ["Read", "src/utils/date.ts", "", ""],
            ["Edit", "src/utils/date.ts", "+8 −3", ""],
            ["Edit", "tests/date.test.ts", "+2 −1", ""],
            ["Bash", "npm test", "✓ 14 / 14", "good"],
        ],
        "result_jp": "成功しました。",
        "result_en": "Successful.",
        "chips": ["3 tests corrigés", "2 fichiers", "14 / 14 ✓"],
        "res_audio": "assets/voice/kyoko_e_res.wav",
        "res_subs": [
            ["告。成功しました。", "Avis : succès."],
            ["失敗していたテスト三件を修正しました。", "Les 3 tests en échec ont été corrigés."],
        ],
    },
}

TEMPLATE = (ROOT / "templates" / "flow.tpl.html").read_text()

for name, cfg in FLOWS.items():
    A = dur(Path(cfg["ack_audio"]).name)
    R = dur(Path(cfg["res_audio"]).name)
    t_ack = 3.2                      # sage core appears and speaks
    t_notice = t_ack + A + 0.3       # viewfinder notice
    t_panel = t_notice + 1.4         # execution panel (form C)
    t_result = t_panel + 4.6         # result announcement (form B)
    t_voice = t_result + 1.2         # result voice starts
    total = round(t_voice + R + 1.2, 1)
    cfg["T"] = {"ack": t_ack, "A": A, "notice": t_notice, "panel": t_panel, "result": t_result, "voice": t_voice, "R": R, "total": total}
    html = (
        TEMPLATE.replace("__ID__", cfg["id"])
        .replace("__TOTAL__", str(total))
        .replace("__ACK_AUDIO__", cfg["ack_audio"])
        .replace("__ACK_START__", str(t_ack + 0.3))
        .replace("__ACK_DUR__", str(A))
        .replace("__RES_AUDIO__", cfg["res_audio"])
        .replace("__RES_START__", str(t_voice))
        .replace("__RES_DUR__", str(R))
        .replace("__CFG__", json.dumps(cfg, ensure_ascii=False))
    )
    (ROOT / "compositions" / f"{name}.html").write_text(html)
    print("wrote", name, cfg["T"])
