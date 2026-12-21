#!/usr/bin/env python3
"""驗證題庫 data/questions.json。

檢查項目：
  1. 格式：必要欄位、id 唯一、topic 存在、每組選項 4 個且不重複、答案在選項裡。
  2. 重複：標題重複、程式碼幾乎一樣（識別字正規化後相似度 ≥ 0.95）都算錯誤。
     刻意做成對照的兩題要互相列在 related 裡，而且答案必須不同。
  3. Python 片段：能被 ast.parse 解析。
  4. C# 片段（加 --csharp）：全部包進一個專案用 dotnet build 編譯。

用法：
  python3 tools/validate.py
  python3 tools/validate.py --csharp
  python3 tools/validate.py --neighbors heap-004 graphs-005   # 新題查重：列出最像的 3 題
  python3 tools/validate.py --csharp --dotnet "/mnt/c/Program Files/dotnet/dotnet.exe"
"""
import argparse
import ast
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "questions.json")

ID_PATTERN = re.compile(r"^[a-z0-9-]+-\d{3}$")

# C# 片段共用的型別與輔助方法。片段裡用到新的型別時，加在這裡。
CS_PRELUDE = """
using System;
using System.Collections.Generic;
using System.Linq;

public class ListNode
{
    public int val;
    public ListNode next;
    public ListNode(int val = 0, ListNode next = null) { this.val = val; this.next = next; }
}

public class TreeNode
{
    public int val;
    public TreeNode left, right;
    public TreeNode(int val = 0) { this.val = val; }
}

public class CountingTrieNode
{
    public Dictionary<char, CountingTrieNode> children = new Dictionary<char, CountingTrieNode>();
    public int count;
}

public abstract class QBase
{
    protected ListNode MergeTwo(ListNode a, ListNode b)
    {
        var dummy = new ListNode();
        var tail = dummy;
        while (a != null && b != null)
        {
            if (a.val <= b.val) { tail.next = a; a = a.next; }
            else { tail.next = b; b = b.next; }
            tail = tail.next;
        }
        tail.next = a ?? b;
        return dummy.next;
    }
}
"""

CS_PROJ = """<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Library</OutputType>
    <TargetFramework>{tfm}</TargetFramework>
    <Nullable>disable</Nullable>
    <ImplicitUsings>disable</ImplicitUsings>
    <NoWarn>CS0168;CS0219;CS8321</NoWarn>
  </PropertyGroup>
</Project>
"""


def fail(errors, qid, msg):
    errors.append(f"[{qid}] {msg}")


def check_choice_block(errors, qid, name, block):
    if not isinstance(block, dict):
        fail(errors, qid, f"{name} 必須是物件")
        return
    answer = block.get("answer")
    choices = block.get("choices")
    if not isinstance(answer, str) or not answer:
        fail(errors, qid, f"{name}.answer 缺少或不是字串")
    if not isinstance(choices, list) or len(choices) != 4:
        fail(errors, qid, f"{name}.choices 必須剛好 4 個")
        return
    if len(set(choices)) != 4:
        fail(errors, qid, f"{name}.choices 有重複")
    if answer not in choices:
        fail(errors, qid, f"{name}.answer {answer!r} 不在 choices 裡")


def validate_schema(data):
    errors = []
    topics = data.get("topics", [])
    topic_keys = [t["key"] for t in topics]
    if len(set(topic_keys)) != len(topic_keys):
        errors.append("topics 的 key 有重複")
    seen_ids = set()
    for q in data.get("questions", []):
        qid = q.get("id", "<沒有 id>")
        if not ID_PATTERN.match(qid):
            fail(errors, qid, "id 格式應為 <topic>-<三位數>")
        if qid in seen_ids:
            fail(errors, qid, "id 重複")
        seen_ids.add(qid)
        if q.get("topic") not in topic_keys:
            fail(errors, qid, f"topic {q.get('topic')!r} 不存在")
        elif not qid.startswith(q["topic"] + "-"):
            fail(errors, qid, "id 前綴應該跟 topic 一致")
        for field in ("title", "explain"):
            if not isinstance(q.get(field), str) or not q[field].strip():
                fail(errors, qid, f"缺少 {field}")
        if "context" in q and not isinstance(q["context"], str):
            fail(errors, qid, "context 必須是字串")
        code = q.get("code", {})
        for lang in ("python", "csharp"):
            lines = code.get(lang)
            if not isinstance(lines, list) or not lines or not all(isinstance(x, str) for x in lines):
                fail(errors, qid, f"code.{lang} 必須是非空的字串陣列")
            elif any("\t" in x for x in lines):
                fail(errors, qid, f"code.{lang} 請用空白縮排，不要用 tab")
        check_choice_block(errors, qid, "time", q.get("time"))
        if "space" in q:
            check_choice_block(errors, qid, "space", q["space"])
        if "related" in q and (not isinstance(q["related"], list) or not all(isinstance(x, str) for x in q["related"])):
            fail(errors, qid, "related 必須是題目 id 的陣列")
    return errors


# ---------- 重複題目檢查 ----------

PY_KEYWORDS = set(
    "def return for in if else elif while not and or is None True False class import from "
    "range len lambda break continue yield with as try except finally pass global nonlocal".split()
)
CS_KEYWORDS = set(
    "public private protected static void int long bool char string var new return for foreach in "
    "if else while do break continue null true false class readonly const out ref using".split()
)
NEAR_DUPLICATE = 0.95  # 相似度到這裡幾乎就是同一段程式碼


def code_tokens(lines, keywords):
    """把程式碼轉成 token 序列，識別字一律換成 ID，所以只改變數名稱也會被抓到。"""
    text = "\n".join(lines)
    text = re.sub(r"#.*|//.*", "", text)
    tokens = re.findall(r"[A-Za-z_]\w*|\d+|\S", text)
    return [t if t in keywords or not re.match(r"[A-Za-z_]", t) else "ID" for t in tokens]


def norm_title(title):
    return re.sub(r"[\s（）()「」、，,.。：:？?！!·]", "", title).lower()


def similarity(a, b):
    import difflib
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def pair_similarity(qa, qb, cache):
    def toks(q):
        if q["id"] not in cache:
            cache[q["id"]] = (
                code_tokens(q["code"]["python"], PY_KEYWORDS),
                code_tokens(q["code"]["csharp"], CS_KEYWORDS),
            )
        return cache[q["id"]]
    pa, ca = toks(qa)
    pb, cb = toks(qb)
    return max(similarity(pa, pb), similarity(ca, cb))


def same_answers(qa, qb):
    def ans(q, key):
        return q[key]["answer"] if key in q else None
    return ans(qa, "time") == ans(qb, "time") and ans(qa, "space") == ans(qb, "space")


def validate_duplicates(data):
    errors = []
    qs = data["questions"]
    by_id = {q["id"]: q for q in qs}
    titles = {}
    for q in qs:
        key = norm_title(q["title"])
        if key in titles:
            fail(errors, q["id"], f"標題跟 {titles[key]} 重複")
        titles[key] = q["id"]
        for rid in q.get("related", []):
            other = by_id.get(rid)
            if other is None:
                fail(errors, q["id"], f"related 指到不存在的題目 {rid}")
            elif q["id"] not in other.get("related", []):
                fail(errors, q["id"], f"related 必須雙向標注（{rid} 也要列出 {q['id']}）")
            elif same_answers(q, other):
                fail(errors, q["id"], f"跟對照題 {rid} 的答案完全一樣，這是重複題，不是對照題")
    cache = {}
    for i, qa in enumerate(qs):
        for qb in qs[i + 1:]:
            if qb["id"] in qa.get("related", []):
                continue
            r = pair_similarity(qa, qb, cache)
            if r >= NEAR_DUPLICATE:
                fail(errors, qa["id"], f"程式碼跟 {qb['id']} 幾乎一樣（相似度 {r:.2f}）")
    return errors


def print_neighbors(data, ids, top=3):
    """列出指定題目最像的幾題，給出題者人工判斷是不是同一個概念。"""
    qs = data["questions"]
    by_id = {q["id"]: q for q in qs}
    cache = {}
    for qid in ids:
        q = by_id.get(qid)
        if q is None:
            print(f"[{qid}] 找不到這題")
            continue
        scored = []
        for other in qs:
            if other["id"] == qid:
                continue
            code_r = pair_similarity(q, other, cache)
            title_r = similarity(norm_title(q["title"]), norm_title(other["title"]))
            scored.append((max(code_r, title_r), code_r, title_r, other))
        scored.sort(key=lambda x: -x[0])
        print(f"[{qid}] {q['title']}（{q['time']['answer']}）")
        for _, code_r, title_r, other in scored[:top]:
            mark = "  ← related" if other["id"] in q.get("related", []) else ""
            print(f"    程式碼 {code_r:.2f}／標題 {title_r:.2f}  {other['id']} {other['title']}（{other['time']['answer']}）{mark}")


def validate_python(data):
    errors = []
    for q in data["questions"]:
        src = "\n".join(q["code"]["python"]) + "\n"
        try:
            ast.parse(src)
        except SyntaxError as e:
            fail(errors, q["id"], f"Python 語法錯誤（第 {e.lineno} 行）：{e.msg}")
    return errors


def cs_class_name(qid):
    return "Q_" + re.sub(r"[^A-Za-z0-9]", "_", qid)


def to_host_path(path, dotnet):
    """WSL 呼叫 Windows 的 dotnet.exe 時，路徑要轉成 Windows 格式。"""
    if dotnet.lower().endswith(".exe") and shutil.which("wslpath"):
        return subprocess.check_output(["wslpath", "-w", path], text=True).strip()
    return path


def validate_csharp(data, dotnet, tfm):
    parts = [CS_PRELUDE]
    for q in data["questions"]:
        body = "\n".join("    " + line if line else "" for line in q["code"]["csharp"])
        parts.append(f"\n// {q['id']}\npublic class {cs_class_name(q['id'])} : QBase\n{{\n{body}\n}}\n")
    # 編譯用的暫存專案放在 repo 底下的 .cache（Windows 版 dotnet 讀不到 WSL 的 /tmp）
    cache = os.path.join(ROOT, ".cache")
    os.makedirs(cache, exist_ok=True)
    work = tempfile.mkdtemp(prefix="cs-check-", dir=cache)
    try:
        with open(os.path.join(work, "Check.csproj"), "w", encoding="utf-8") as f:
            f.write(CS_PROJ.format(tfm=tfm))
        with open(os.path.join(work, "Snippets.cs"), "w", encoding="utf-8") as f:
            f.write("".join(parts))
        proj = to_host_path(os.path.join(work, "Check.csproj"), dotnet)
        result = subprocess.run(
            [dotnet, "build", proj, "-nologo", "-v", "q", "-clp:NoSummary"],
            capture_output=True, text=True,
        )
        if result.returncode == 0:
            return []
        out = result.stdout + result.stderr
        errors = []
        src_lines = "".join(parts).split("\n")
        for m in re.finditer(r"Snippets\.cs\((\d+),\d+\): error (\w+): ([^\[\r\n]+)", out):
            line_no = int(m.group(1))
            owner = "?"
            for i in range(line_no - 1, -1, -1):
                if src_lines[i].startswith("// "):
                    owner = src_lines[i][3:].strip()
                    break
            errors.append(f"[{owner}] C# {m.group(2)}: {m.group(3).strip()}")
        if not errors:
            errors.append("dotnet build 失敗：\n" + out[-3000:])
        return sorted(set(errors))
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--csharp", action="store_true", help="用 dotnet build 編譯所有 C# 片段")
    parser.add_argument("--dotnet", default=os.environ.get("DOTNET", "dotnet"), help="dotnet 執行檔路徑")
    parser.add_argument("--tfm", default="net8.0", help="編譯用的 TargetFramework")
    parser.add_argument("--neighbors", nargs="+", metavar="ID", help="列出這些題目最相似的 3 題（新題查重用）")
    args = parser.parse_args()

    with open(DATA, encoding="utf-8") as f:
        data = json.load(f)

    errors = validate_schema(data)
    if not errors:
        errors += validate_duplicates(data)
        errors += validate_python(data)
    if not errors and args.neighbors:
        print_neighbors(data, args.neighbors)
        print()
    if not errors and args.csharp:
        errors += validate_csharp(data, args.dotnet, args.tfm)

    count = len(data.get("questions", []))
    if errors:
        print(f"驗證失敗（{len(errors)} 個問題）：")
        for e in errors:
            print("  - " + e)
        sys.exit(1)
    by_topic = {}
    for q in data["questions"]:
        by_topic[q["topic"]] = by_topic.get(q["topic"], 0) + 1
    print(f"OK：{count} 題通過驗證" + ("（含 C# 編譯）" if args.csharp else ""))
    for t in data["topics"]:
        print(f"  {t['key']:<16} {by_topic.get(t['key'], 0)}")


if __name__ == "__main__":
    main()
