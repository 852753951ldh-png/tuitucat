# 安全说明（Security Policy）

## 本机运行与隐私模型
- **仅监听本机回环地址**：本地服务固定绑定 `127.0.0.1` 随机端口，不会向局域网或公网开放。
- **同源与 DNS 重绑定防护**：后端中间件仅放行 `Host` / `Origin` 为 `127.0.0.1` 或 `localhost` 的请求，并拦截 `cross-site` 跨站写入请求。
- **无开放式代理**：`/api/thumb` 与 `/api/preview` 仅代理当前会话解析后登记在内存中的媒体条目 ID，不接受任意外部 URL。
- **零遥测、零上传 Cookie**：若用户选择启用本地代理或 Cookie（Edge / Chrome / `cookies.txt`），相应配置仅保存在本地 `config.json` 并仅传递给本机 `yt-dlp`。

## 请勿提交或分享以下内容
- `downloads/`（已下载的第三方媒体文件）
- `history.json` / `parse_history.json` / `jobs.json`（本地已存表情记录、提取历史与任务记录）
- `config.json`（可能包含本地代理地址或文件路径）
- `cookies.txt` 或包含账号凭据的文件
- `app.log` 或包含个人路径、Cookie 的截图/报错日志

## 发现安全问题
如果在使用或审查源码时发现安全隐患（如路径校验绕过、跨站请求风险等），请通过仓库的 GitHub Issues 或 Private Vulnerability Reporting 联系维护者，并在报告中脱敏移除个人路径与凭据。
