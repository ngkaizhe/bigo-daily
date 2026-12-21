---
name: add-bigo-questions
description: 幫「每日 Big-O」題庫（data/questions.json）新增原創的時間／空間複雜度猜謎題，查重、驗證後 commit 並 push 到 main，讓 GitHub Pages 自動更新。使用者說「加題目」「擴充題庫」「新增 Big-O 題」「/add-bigo-questions」，或 GitHub Actions 的「新增題目」workflow 呼叫時使用。可帶參數：題數（預設 10）與主題 key（例如 `10 binary-search`）。
---

# 新增 Big-O 題目

這個 repo 是一個每天一題的 Big-O 猜謎網站。題庫在 `data/questions.json`，網站直接讀這個檔案，push 到 main 之後 GitHub Pages 會自動更新。

**答案錯了，這個遊戲就沒有意義。** 寧可少出一題，也不要出一題有爭議的題目。

## 參數

- 第一個數字：要新增的題數，預設 10，上限 15。
- 主題 key（可選）：只出這個主題。沒指定時，依下面的「挑主題」規則決定。

## 步驟

### 1. 了解現況

1. `git pull` 拿最新版本。
2. 讀 `data/questions.json`，統計每個主題的題數，**把所有既有題目的 `title`、`context` 和考的重點（哪個陷阱、哪種複雜度來源）列成一張清單**，出題前先對照，避免重複。重複的定義見下面的「查重」。
3. 跑一次 `python3 tools/validate.py`，確認起點是乾淨的。

### 2. 挑主題

沒有指定主題時：

- 優先補題數最少的主題，讓每個主題至少有 5 題。
- 每批至少放 1 題跟 log n 有關的題目（二分搜、除以常數的迴圈、heap、平衡樹高度、調和級數、對答案範圍二分），使用者對 log n 的直覺比較弱。
- 每批至少放 1 題「容易誤判」的題目（見下面的陷阱清單）。

### 3. 出題

每題的格式（看現有題目當範例）：

```json
{
  "id": "<topic>-<三位數流水號，接在該主題目前最大號碼後面>",
  "topic": "<topics 裡的 key>",
  "title": "<10～16 字的題目名稱，描述程式在做什麼，不要洩漏答案>",
  "context": "<定義所有出現在答案裡的變數，例如 n = len(nums)、m = len(b)；有前提就寫，例如『已排序』『問最壞情況』>",
  "code": { "python": ["逐行"], "csharp": ["逐行"] },
  "time":  { "answer": "O(...)", "choices": ["4 個選項，含答案"] },
  "space": { "answer": "O(...)", "choices": ["4 個選項，含答案"] },
  "explain": "繁體中文、台灣用語的解釋。段落之間用 \\n\\n，行內程式碼用反引號。",
  "related": ["<可選：刻意做成對照的題目 id，雙方都要互相列出>"]
}
```

改檔時用 Python 讀進來、append、再用 `json.dump(data, f, ensure_ascii=False, indent=2)` 寫回並補一個結尾換行，保持現有排版。新題加在 questions 陣列的最後面。

`space` 可以省略：空間複雜度會因為語言或實作而不同（例如就地排序的額外空間、hash set 的大小取決於字元集）時，就不要問，在 explain 裡說明為什麼不問。

#### 出題規則

- **原創**：自己寫程式碼片段，不要整段照抄 LeetCode／NeetCode 的題解或官方解答。可以用同樣的演算法概念，但函式名稱、題目包裝、細節要自己的。
- **兩種語言的複雜度必須一模一樣**。Python 和 C# 行為不同的地方要特別注意：
  - Python 切片 `a[i:j]` 會複製；C# 對陣列用 range `a[i..j]` 也會複製，但 `Span`、`Take()` 不會。
  - Python 的 `s += ch` 在 CPython 有就地擴充的優化，不要用它當 O(n²) 的題目；用「往前接」`ch + s` 或在 explain 裡講清楚。
  - Python 整數是任意精度；題目跟數值大小有關時，在 context 寫「以 n 的數值大小來看」，C# 用 `long`。這類題目（位元、位數、gcd）在 explain 裡要補一句：固定 32／64 位元整數的圈數有上限，也常被說成 O(1)，這題以數值大小來看。
  - `PriorityQueue` 用整批元素建構時才會 heapify（O(n)）；一個一個 Enqueue 是 O(n log n)。
- **答案取最緊的上界（tight bound）**，而且是題目 context 指定的情況。
- **最好和最壞情況的複雜度不同時，context 一定要寫明問哪一種**，最好附上會觸發它的輸入（例如「問最壞情況，例如 nums 由大到小」）。不要只靠「沒寫就是最壞」的慣例，使用者會卡在這種爭議上。
- explain 的每一句論證都要邏輯完整、讀得通；寫完自己再讀一次，特別是證明「為什麼會減半／為什麼是攤提」的句子。
- **選項**：4 個，不能重複，**干擾選項不能跟正確答案等價**（例如答案 O(1) 時不能放 O(2)、O(26)；答案 O(n) 時不能放 O(2n)、O(n + 5)）。干擾選項要是使用者真的可能誤選的答案，例如忘了切片成本、忘了遞迴堆疊、把攤提 O(n) 看成 O(n²)。
- **explain** 要說明「為什麼」：迴圈跑幾圈、每圈成本多少、怎麼加總。有陷阱就點出陷阱，有更好的寫法就提一句。數字感（n = 一百萬時大約幾步）對 log n 的題目特別有幫助。
- C# 片段只寫方法或類別本體，省略 `using System; using System.Collections.Generic; using System.Linq;`。可以用的共用型別：`ListNode`（val、next）、`TreeNode`（val、left、right）、`CountingTrieNode`（children、count），以及繼承來的 `MergeTwo(ListNode, ListNode)`。需要新的共用型別時，加到 `tools/validate.py` 的 `CS_PRELUDE`。
- 縮排用 4 個空白。每行不要太長（手機上要能看），大約 70 字元內。

#### 值得出的陷阱題（挑還沒出過的）

- 迴圈裡的字串累加、`in list` vs `in set`、`list.pop(0)`／`insert(0, x)`、`del` 中間元素
- 切片的複製成本（包含遞迴裡傳切片）
- 「迴圈裡有迴圈」但攤提後是 O(n)：單調堆疊、滑動視窗、只從起點展開
- 內層範圍跟外層變數有關，要實際加總，不能直接相乘（例如從 i 開始翻倍是 O(n)、步長 i 是 O(n log n)）
- 遞迴的呼叫堆疊空間、記憶化前後的差別、遞迴樹的分支數
- log 的底數不影響 Big-O、`n` 的數值 vs `n` 的位數
- heapify O(n) vs 逐一 push O(n log n)
- 排序後的成本主導、sort 裡的 key 函式
- 圖的 O(V + E) vs 用了錯的資料結構變成 O(V·E)
- 字串比較、hash 字串本身是 O(長度)

### 4. 查重（每一題都要做）

以下任一種情況都算重複，要換題：

- 同一個程式碼模式＋同一個答案，只是換了變數名、函式名或包裝的故事。
- 考的是同一個陷阱、同一種複雜度來源（例如已經有「迴圈裡 `pop(0)` → O(n²)」，就不要再出「迴圈裡 `RemoveAt(0)`」）。
- 只是把既有題目的輸入換一種資料結構，但推理過程一模一樣。

可以接受的「相似」：刻意做成對照的兩題，例如同一個目標用 list 和 set 各寫一次，答案不同、讓使用者比較。這種要在兩題都加上 `related` 互相指向，驗證腳本會檢查兩題的答案確實不同。

做法：

1. 寫好新題後跑 `python3 tools/validate.py --neighbors <所有新題 id>`，它會列出每題最像的 3 題（程式碼相似度與標題相似度）。
2. **逐題**看列出來的鄰居，跟步驟 1 的清單對照，問自己：「使用者答過那題之後，這題還能讓他學到新東西嗎？」不能就換題。
3. 驗證腳本會直接擋下標題重複、或程式碼正規化後相似度 ≥ 0.95 的題目；但相似度低不代表不重複（同一個概念可以寫成很不一樣的程式碼），所以第 2 步的人工判斷不能省。
4. 新題彼此之間也要查重。

### 5. 驗證（全部通過才能 commit）

1. 跑驗證腳本，含 C# 編譯：

   ```bash
   python3 tools/validate.py --csharp
   ```

   找不到 `dotnet` 時用 `--dotnet <路徑>` 指定。在 WSL 上可能是 `--dotnet "/mnt/c/Program Files/dotnet/dotnet.exe"`。真的沒有 dotnet 可用時，C# 片段要逐行人工檢查，並在最後回報裡註明「C# 未編譯」。

2. **實測**：凡是答案靠「數迴圈次數」得出的題目（尤其是 log n、攤提、加總類），寫一小段 Python 實際跑幾個不同的 n，印出步數和 `步數 / 預期函數` 的比值，確認比值趨近常數。用 `python3 -I` 執行，腳本放在暫存目錄，不要 commit。
3. 用幾組小輸入實際執行 Python 片段，確認程式本身是對的（回傳值合理、不會丟例外）。
4. 自己再當一次挑戰者：假設一個很懂演算法的面試官看這題，他會不會說「答案其實是另一個」？會的話就改題目、改 context，或刪掉這題。

### 6. Commit 與 push

- 直接 commit 到 main 並 push（GitHub Pages 從 main 部署）。這是使用者自己的練習用 repo，已經同意自動更新。
- **commit message 不要寫答案**，使用者會看到 commit 紀錄。只寫新增了哪些題目 id 和主題：

  ```bash
  git add data/questions.json tools/validate.py
  git commit -m "feat: 新增 10 題（binary-search ×3、heap ×2、graphs ×2、dp-1d ×3）" -m "binary-search-008, binary-search-009, heap-004, graphs-005, dp-1d-006" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
  git push
  ```

- push 失敗（例如遠端有新的 commit）時，`git pull --rebase` 後重新跑驗證再 push。不要 force push。

### 7. 回報

用繁體中文簡短回報：新增了幾題、各屬於哪個主題、題庫現在總共幾題、有沒有因為重複或有爭議而放棄的題目。**不要在回報裡寫出題目的答案**，使用者之後要自己作答。
