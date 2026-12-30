<div align="center">
  <img src="static/logo.png" width="96" alt="推图猫 Logo">
  <h1>推图猫 · 推特动图采收小栈</h1>
  <p><strong>多链批量采收 → 悬停预览挑图 → 拖动调 1:1 重点框 → 按日期自动归档 → 一键导出微信表情包</strong></p>
  <p>
    <a href="https://github.com/852753951ldh-png/tuitucat/releases/latest"><img src="https://img.shields.io/badge/下载-Windows%20免安装版%20(.exe)-07C160.svg" alt="下载 Windows 免安装版"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/协议-MIT-3776AB.svg" alt="MIT 协议"></a>
    <img src="https://img.shields.io/badge/平台-Windows%2010%2F11-0078D6.svg" alt="Windows 10/11">
  </p>
</div>

X（推特）上的动图底层其实是无声循环视频，没法直接右键另存为微信表情。**推图猫**做成一个清爽趁手的本机小栈：**有独立猫猫图标、无黑色命令行窗口**，一次丢进好多条链接，先看先挑、想裁哪就拖哪、收过的自动按日期分好文件夹，每次打开都能看到之前存下的表情墙。

```mermaid
flowchart LR
    A["批量粘贴链接\n（紧贴无换行也行）"] --> B["自动去重提取\n（跳过已提取链接）"]
    B --> C["悬停预览 & 挑图\n（拖动绿色 1:1 框）"]
    C --> D["按日期归档导出\n（downloads/2026-12-30）"]
    D --> E["定位拖进微信\n（添加为动态表情）"]
```

---

## 直接下载（推荐给朋友 · 免装 Python）

前往右侧 **[Releases 最新发布页](https://github.com/852753951ldh-png/tuitucat/releases/latest)** 下载 `TuituCat-v1.0.0-win64.zip`，解压后直接双击 **`推图猫.exe`** 即可使用：

- **自带猫猫图标**（程序图标、任务栏、浏览器标签页统一）
- **完全无黑色命令行窗口**（GUI 子系统构建）
- **免安装、绿色便携**（下载的表情、偏好设置与历史记录均保存在 `推图猫.exe` 同目录）

> **首次运行提示：**
> 1. **转换动图需要 `ffmpeg`，备用解析需要 `yt-dlp`**：打开程序如果顶部出现黄色提示条，在 PowerShell 运行：
>    ```powershell
>    winget install yt-dlp.yt-dlp
>    winget install Gyan.FFmpeg
>    ```
>    也可以直接把 `ffmpeg.exe` / `ffprobe.exe` / `yt-dlp.exe` 放到 `推图猫.exe` 旁边的 **`tools\`** 文件夹里（免改系统环境变量）。
> 2. **Windows SmartScreen 提示**：由于开源个人软件未购买商业代码签名证书，首次双击若提示「Windows 已保护你的电脑」，点 **「更多信息」→「仍要运行」** 即可。Release 页附带 `SHA256` 校验值，源码完全公开，也可以自己用 `打包程序.bat` 重新构建。

---

## 好用在哪

- **多链一次采收，不重复提取**
  - 支持多行粘贴、带文字的分享文案，甚至首尾紧贴没换行的链接（粘贴时自动拆行）。
  - **自动跳过已提取**：本批次内自动去重，并对照本地 `parse_history.json` 跳过历史已经提取过的推文，省时间不重抓；也支持一键 **`载入旧卡片`** 或 **`仍要重提`**。
  - X/推特优先通过公开接口 `api.fxtwitter.com` 展开全部动图 / 图片 / 视频（含引用推文）；失败或其他平台（B站、Reddit、TikTok 等）自动回退到本机 `yt-dlp`。
- **历史留档，打开不空荡**
  - **已存表情墙**：按日期分组（`今天` / `昨天` / 具体日期）直接展示本地动图缩略图墙，点开看大图、点 **`定位`** 直接拖进微信。
  - **提取历史**：成功提取过的推文全部留档，随时可以零联网点 **`载入挑图`** 补收漏掉的那几张。
  - **下载队列记忆**：关闭重启后仍保留最近的下载批次、成品大小与定位入口。
- **默认 1:1 裁方 + 拖动选重点**
  - 默认 `1:1 裁方`（也可切 `原比例` / `1:1 白边`）。
  - 遇到 `16:9` / `9:16` / `3:4` 等非正方形素材，点卡片底部 **`调1:1框`** 就能在放大预览里直接拖动绿色虚线框，或点 `偏左 / 居中 / 偏右`（竖图 `偏上 / 居中 / 偏下`）锁住主角。
- **按日期分目录保存**
  - 默认开启 **`按日期建子文件夹`**，每次采收自动放进 `downloads\2026-12-30\` 这样的目录里（可在「偏好设置」中开关，也能叠加「每条推文单独建子文件夹」）。
- **微信表情包自适应压制**
  - 提供 `微信动图 ≤1M`（默认）、`投稿 ≤500K`、`高清动图`、`保留原文件`、`动图+原视频` 五档。
  - 使用 `ffmpeg` 双遍调色板高质量转换；超标时按 `260 → 240 → 220 → 200 → 180` 平滑降档，尽量保住清晰度。

---

## 从源码运行与自己打包

### 1. 克隆项目

```powershell
git clone https://github.com/852753951ldh-png/tuitucat.git
cd tuitucat
```

### 2. 安装依赖

- 双击 **`安装依赖.bat`**，或手动执行：
  ```powershell
  python -m pip install -r requirements.txt
  ```

### 3. 启动小栈

- 双击 **`启动工具.bat`**（自动用 `pythonw` 启动桌面窗口），或终端运行 `python main.py --browser`。

### 4. 自己打包单文件 `.exe`

- 双击 **`打包程序.bat`**（自动调用 PyInstaller），生成带图标、无黑框的 `dist\推图猫.exe`。

---

## 常见问题

- **提取超时 / 预览加载不出来**
  - 点右上角「设置」，在 **网络代理** 中填入本地代理地址（如 `http://127.0.0.1:7890`）；留空时默认跟随系统环境变量代理。
- **提示推文需要登录 / 年龄限制**
  - 点「设置 → 登录 Cookie 来源」，选择 `Edge`、`Chrome` 或本地 `cookies.txt` 文件（仅传给本机 `yt-dlp`）。
- **以前提取过的推文想重新抓一遍**
  - 取消勾选输入框旁的 **`跳过已提取`**，或在「已跳过提示条」里直接点 **`仍要重提`**。
- **如何把成品放进微信**
  - 在「下载队列」或「已存表情」里点 **`定位`**，把 `.gif` 拖进微信「文件传输助手」发送 → 右键 → **「添加到表情」**（手机微信会自动同步）。

---

## 隐私与安全

详情见 [SECURITY.md](SECURITY.md)。

- 仅监听 `127.0.0.1` 随机端口，不对外网或局域网开放。
- 内置 `Host` / `Origin` / `Sec-Fetch-Site` 同源校验，拦截恶意网页跨站请求。
- `downloads/`、`history.json`、`parse_history.json`、`jobs.json`、`config.json`、`*cookies*.txt`、`app.log` 均已写入 `.gitignore`，**切勿将 Cookie 文件或私人日志提交到公开仓库**。

---

## 项目结构

```text
.
├── main.py                # 入口（适配源码与 PyInstaller 打包模式）
├── build_exe.py           # 单文件无黑框 Windows .exe 构建脚本
├── app/
│   ├── config.py          # 偏好配置与工具路径查找（env / tools/ / PATH）
│   ├── parser.py          # 多链拆分去重、fxtwitter 与 yt-dlp 解析
│   ├── converter.py       # ffmpeg 调色板转换、平滑压制、1:1 焦点裁剪
│   ├── jobs.py            # 按日期保存、提取/已存历史持久化与并发队列
│   └── server.py          # FastAPI 接口与本机同源安全防护
├── static/
│   ├── logo.png / .ico    # 推图猫统一应用图标
│   ├── index.html         # 界面结构
│   ├── styles.css         # 清爽暖色主题样式
│   └── app.js             # 采收交互、表情墙、提取历史、1:1 绿框拖动
├── config.example.json    # 默认配置示例
├── requirements.txt       # Python 依赖清单
├── 安装依赖.bat            # Windows 一键装依赖与环境检测
├── 打包程序.bat            # Windows 一键构建单文件 .exe
├── 启动工具.bat            # Windows 源码桌面端启动脚本
├── SECURITY.md            # 安全与隐私说明
└── LICENSE                # MIT 开源协议
```

---

## 协议与声明

- 基于 [MIT License](LICENSE) 开源。
- 仅供个人学习、交流与合理使用。请遵守目标平台条款与法律法规，尊重原作者版权，勿用于侵权或商业分发。
