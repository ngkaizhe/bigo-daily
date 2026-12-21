# 每日 Big-O

每天一題的時間／空間複雜度猜謎，開工前花 5 分鐘暖腦。題目照 NeetCode 150 的主題分類，每題都有 Python 和 C# 兩種版本。

## 玩法

- 同一天打開都是同一題，隔天換題（以日期當亂數種子）。
- 「目前練到」選一個主題後，每日題約有 6 成出自這個主題，其餘出自前面已經練過的主題。
- 每日題會優先挑你還沒看過的題目；全部看過之後，挑最久沒看到的。
- 可以勾選「加問空間複雜度」。作答後會顯示解釋。
- 「再練一題」不計入每日紀錄。
- 「題庫」頁會按主題列出每一題的狀態：沒看過、看過、答對、答錯。
- 連續天數、全對率、看過哪些題目都存在瀏覽器的 localStorage，換裝置或清除網站資料就會重來。

## 本機執行

網站是純靜態檔案，但要透過 HTTP 讀 `data/questions.json`，所以不能直接雙擊 `index.html`：

```bash
python3 -m http.server 8000
# 打開 http://localhost:8000
```

## 新增題目

題庫在 [`data/questions.json`](data/questions.json)，格式與出題規則寫在 [`.claude/skills/add-bigo-questions/SKILL.md`](.claude/skills/add-bigo-questions/SKILL.md)。

有兩種方式：

1. **網站上的按鈕**：「題庫」頁最下面的「新增 10 題」會打開 GitHub Actions 的「新增題目」workflow，按 Run workflow 就會由 Claude 出題、查重、驗證並 push，網站跟著更新。
   - 第一次使用前要設定 secret：在本機執行 `claude setup-token` 產生 token，再執行 `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R ngkaizhe/bigo-daily` 貼上。用這個 token 跑的用量計入 Claude 訂閱，不走 API 計費。
2. **在 Claude Code 裡**執行 `/add-bigo-questions`（可加參數，例如 `/add-bigo-questions 10 binary-search`）。

手動加題的話，改完先跑驗證：

```bash
python3 tools/validate.py            # 格式與 Python 語法
python3 tools/validate.py --csharp   # 再加上 C# 編譯（需要 .NET SDK）
```

## 檔案結構

```
index.html               頁面
styles.css               樣式（自動跟隨系統深色模式）
app.js                   出題、作答、紀錄
data/questions.json      題庫
tools/validate.py        題庫驗證腳本
.claude/skills/          擴充題庫用的 Claude Code skill
```
