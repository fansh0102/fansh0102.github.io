# Cloudflare Workers 免费鉴权部署指南

本目录提供用于校验 Google Authenticator (TOTP) 6 位动态验证码的边缘接口，GitHub 公开仓库中不会保存任何密钥。

## 网页后台一键部署（无需安装 CLI，约 1 分钟）

1. 登录 Cloudflare 控制台：https://dash.cloudflare.com/
2. 左侧菜单进入 **Compute (Workers)** → **Workers & Pages** → **Create** → **Create Worker**。
3. 将名字设为例如 `felix-web-auth`，点击 **Deploy** 后点击 **Edit code**，将同目录下的 `worker.js` 全部内容覆盖粘贴进去并点击右上角 **Deploy**。
4. 进入该 Worker 的 **Settings** → **Variables and Secrets**，点击 **Add** 添加以下变量（前两项类型选 **Secret**）：
   - `TOTP_SECRET`：填本地 `.env.local` 中的 `TOTP_SECRET`（同手机 Google Authenticator 绑定的 32 位密钥）
   - `DATA_KEY`：填本地 `.env.local` 中的 `DATA_KEY`（用于解密网站正文和 PPT 课件）
   - `ALLOWED_ORIGIN`（选填，普通变量）：`https://fansh0102.github.io`
5. 复制这个 Worker 的访问地址（例如 `https://felix-web-auth.你的子域.workers.dev`），填回本地 `.env.local` 的 `AUTH_ENDPOINT=` 后，运行一次 `node build-site.mjs` 再推送到 GitHub 即可。
