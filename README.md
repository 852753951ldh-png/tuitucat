# 推图猫 · TuituCat

> **一次粘贴多条 X/推特链接 → 悬停预览全部动图/图片/视频 → 自由勾选 + 拖动调整 1:1 重点框 → 一键导出 ≤1MB 微信表情包 GIF。**

[![License: MIT](https://img.shields.io/badge/License-MIT-07C160.svg)](LICENSE)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-3776AB.svg)](https://www.python.org/)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0078D6.svg)](#快速开始)

X（推特）上的 `GIF` 底层其实是无声循环 MP4，无法直接右键另存为微信表情包。**推图猫**采用类似批量解析工具的工作流：一次扔进多条链接（连在一起没换行也没关系），自动展开每条推文里的所有媒体，只挑喜欢的几张，默认按 `1:1` 正方形导出可直接拖进微信添加的 `.gif`。

---

## 核心特性

- **多链接批量提取（自动去重 + 保序）**
  - 支持多行粘贴、带文字的整段分享文案，甚至首尾紧贴无换行的多条链接（粘贴时自动拆行）。
  - X/推特优先使用公开接口 `api.fxtwitter.com` 展开混合多图/GIF/视频（支持引用推文）；失败或其他平台（B站、Reddit、TikTok 等）自动回退到本机 `yt-dlp`。
- **分组卡片 + 悬停动态预览 + 自由勾选**
  - 每条推文独立成组，支持 `全选本组` / `取消本组`、按类型筛选（`全部` / `GIF` / `视频` / `图片`）、`全选 GIF`、`反选` 和失败单条重试。
  - 鼠标移到 GIF/视频卡片上自动循环播放，点击卡片勾选，放大灯箱支持键盘 `←` / `→` 切换、`空格` 勾选、`Esc` 关闭。
- **默认 1:1 裁剪 + 可视化拖动调重点**
  - 默认采用 `1:1 裁剪正方形`（也可切换 `原比例` 或 `1:1 白边正方形`）。
  - 遇到 `16:9` / `9:16` / `3:4` 等非正方形素材时，点卡片底部 **`调1:1框`** 即可在放大预览里**拖动绿色虚线 1:1 框**或一键点 `偏左 / 居中 / 偏右`（竖图 `偏上 / 居中 / 偏下`），确保不切掉主角。
- **微信表情包自适应压缩**
  - 预设：`微信 GIF ≤1MB`（默认）、`投稿 ≤500KB`、`高清 GIF`、`原格式 (MP4/JPG)`、`GIF+原视频`。
  - 使用 `ffmpeg` 双遍调色板高质量转换；体积超标时按 `260 → 240 → 220 → 200 → 180` 平滑多档压缩，尽量保住清晰度。
- **一键定位拖进微信**
  - 右侧「下载任务」抽屉实时展示进度、成品 GIF 动画预览与实际体积，点击 **「定位」** 直接在资源管理器选中文件，拖进微信「文件传输助手」→ 右键 **「添加到表情」** 即可（手机端自动同步）。

---

## 环境要求

1. **Python 3.10+**（建议安装时勾选 `Add Python to PATH`）
2. **yt-dlp** 与 **ffmpeg**（需加入系统 `PATH`，也可通过环境变量 `YTDLP_PATH` / `FFMPEG_PATH` / `FFPROBE_PATH` 指定）

Windows 推荐通过 `winget` 一键安装命令行工具：

```powershell
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

安装完成后重启终端，确保以下命令可用：

```powershell
python --version
yt-dlp --version
ffmpeg -version
```

---

## 快速开始

### 1. 获取代码

```powershell
git clone https://github.com/852753951ldh-png/tuitucat.git
cd tuitucat
```

> 也可以在 GitHub 页面点击 **Code → Download ZIP** 解压使用。

### 2. 安装 Python 依赖

- **方式 A（推荐）**：直接双击 **`INSTALL.bat`**，会自动创建或检测依赖并提示是否缺少 `yt-dlp` / `ffmpeg`。
- **方式 B（命令行）**：

```powershell
python -m pip install -r requirements.txt
```

### 3. 启动程序

- **桌面窗口模式（推荐）**：直接双击 **`启动工具.bat`**（使用 `pywebview` 打开独立窗口，若启动失败会自动回退到默认浏览器）
- **浏览器模式**：

```powershell
python main.py --browser
```

默认保存目录为程序所在目录下的 `downloads/`（可在界面底部或右上角「设置」中修改）。

---

## 常见问题

- **网络连不上 / 解析超时 / 预览加载失败**
  - 打开右上角「设置」，在 **网络代理** 中填入本地代理地址（例如 `http://127.0.0.1:7890`）；留空时默认跟随系统环境变量代理。
- **推文提示需登录 / 年龄限制**
  - 打开「设置 → 登录 Cookie 来源」，选择 `Edge`、`Chrome` 或指定本地 `cookies.txt` 文件（仅传给本机 `yt-dlp`）。
- **如何自定义工具路径**
  - 若不想修改系统 `PATH`，可设置环境变量 `YTDLP_PATH`、`FFMPEG_PATH`、`FFPROBE_PATH` 指向对应可执行文件。
- **启动没有反应或报错**
  - 查看程序目录下的 `app.log`，或用 `python main.py --browser` 在终端查看输出。

---

## 隐私与安全说明

更多详情见 [SECURITY.md](SECURITY.md)。

- 本地服务仅监听 `127.0.0.1` 随机端口，不会对外网或局域网开放。
- 内置 `Host` / `Origin` / `Sec-Fetch-Site` 同源校验，防止恶意网页跨站调用本地接口。
- 媒体缩略图与预览代理仅服务当前会话已解析的条目 ID，不是开放式代理。
- 你的 `config.json`、`history.json`、`downloads/`、`cookies.txt`、`app.log` 均已加入 `.gitignore`，**切勿将 Cookie 文件或包含个人隐私的日志发给他人或提交到公开仓库**。
- 请仅粘贴来自可信来源的链接。

---

## 目录结构

```text
.
├── main.py                # 入口（启动本地 FastAPI + pywebview 桌面窗口）
├── app/
│   ├── config.py          # 配置读写与工具路径查找（PATH / 环境变量）
│   ├── parser.py          # 多链接提取、去重、fxtwitter 与 yt-dlp 解析
│   ├── converter.py       # ffmpeg 调色板转换、自适应压缩、1:1 焦点裁剪
│   ├── jobs.py            # 媒体登记表、下载历史与并发任务队列
│   └── server.py          # FastAPI 接口与本机同源安全校验
├── static/
│   ├── index.html         # 界面结构
│   ├── styles.css         # 样式
│   └── app.js             # 前端交互、悬停预览、1:1 绿框拖动裁剪
├── config.example.json    # 配置项示例
├── requirements.txt       # Python 依赖
├── INSTALL.bat            # Windows 依赖安装与环境检查脚本
├── 启动工具.bat            # Windows 桌面端启动脚本
├── SECURITY.md            # 安全与隐私说明
└── LICENSE                # MIT 开源协议
```

---

## 免责声明与协议

- 本项目采用 [MIT License](LICENSE) 开源。
- 本工具**仅供个人学习、交流与合理使用**。使用前请遵守目标平台的服务条款及当地法律法规，并尊重原作者的版权与肖像权，请勿用于未经授权的商业分发或侵权用途。
- 推文解析依赖公开第三方服务 `api.fxtwitter.com` 与开源工具 `yt-dlp` / `ffmpeg`；接口变动或网络环境差异可能导致部分链接无法解析。
