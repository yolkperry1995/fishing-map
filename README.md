# 苏州钓鱼地图（独立网页版）

三五好友不用 Muse、不用注册，打开链接一起标钓点、互相可见。
地图：Leaflet + 高德免 Key 瓦片（GCJ-02）；天气/指数：Open-Meteo 免费 API；
托管：GitHub Pages（公开仓库）；共享数据：Supabase 免费层（anon key + RLS）。

## 本地运行
```bash
cd ~/workspace/fishing-map && python3 -m http.server 8765
# 浏览器打开 http://localhost:8765
```
未配置 Supabase 时自动降级 localStorage 本地模式（页面右上角会标注）。

## 部署（零预算）
1. GitHub 公开仓库 + GitHub Pages（main 或 gh-pages 分支根目录）。
2. Supabase 免费项目（GitHub 登录，不绑卡、不实名）：
   - SQL Editor 执行 `supabase.sql`（建表 + RLS + 口令删除 RPC）；
   - 把 Project URL 和 anon/publishable key 填入 `config.js` 并推送。
   - 切勿把 service_role/secret key 填进前端。
3. 免费项目 7 天无数据库活动会被暂停（可从控制台恢复，数据不丢）；
   仓库带 `.github/workflows/keepalive.yml` 每天自动 ping 一次防暂停
   （注意：仓库 60 天无推送时 GitHub 会停用定时 workflow，届时手动跑一次即可）。

## 安全说明
- 链接即权限：拿到链接的人都能看和添加钓点，只发给钓友小圈子；
  仓库公开，anon key 受 RLS 约束：只能读公开列、插入，删改必须凭口令哈希走 RPC。
- 删除需添加时自设口令（数据库只存 SHA-256 哈希比对，前端读不到哈希）。
- github.io 与 supabase.co 国内访问可能不稳定，以手机实测为准。
