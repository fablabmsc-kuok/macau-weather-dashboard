# 澳門天氣儀表板（macau-weather-dashboard）

使用澳門地球物理氣象局（data.gov.mo / SMG）開放數據的互動式天氣應用。

## 線上版本（GitHub Pages）

**https://fablabmsc-kuok.github.io/macau-weather-dashboard/**

每次 push 到 `main`，GitHub Actions（`.github/workflows/pages.yml`）會將 `public/` 目錄部署到 GitHub Pages。

### 靜態模式的資料來源

GitHub Pages 只能託管靜態檔案，沒有 Node 代理，所以線上版本由**瀏覽器直接讀取**資料：

1. **SMG XML**：先直接讀取 `https://xml.dsmg.gov.mo/`，失敗再試 `https://xml.smg.gov.mo/`。
   這兩個 SMG 域名目前沒有回傳 `Access-Control-Allow-Origin`，瀏覽器會因 CORS 拒絕直接讀取；
   因此最後才改用公開 CORS 代理 **`https://proxy.cors.dev/`**（後備：`https://cors.tools/proxy?url=`）轉發 SMG XML。
   公開代理屬第三方服務，如其停止服務或限流，SMG 資料可能無法載入（頁面會顯示「部分資料未能載入」）。
2. **Open-Meteo**（第 8–9 天延伸預報及逐時趨勢）：支援 CORS，瀏覽器直接讀取 `https://api.open-meteo.com/`。

程式會記住上次成功的讀取途徑，減少重複失敗請求。相關邏輯在 `public/js/data.js`。

## 本機執行（Node 模式）

```bash
npm start
```

預設 http://localhost:5173 。`server.js` 會提供 `public/` 靜態檔案，並代理 `/api/smg/*` 與 `/api/ext`（有伺服器端快取）。
前端會優先使用同源 Node 代理；如代理不存在（例如 GitHub Pages），自動轉為上述靜態模式。

如只想測試純靜態模式，可直接用任何靜態伺服器提供 `public/`，例如：

```bash
npx serve public
```
