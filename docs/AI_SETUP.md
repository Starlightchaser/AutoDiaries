# 给 AI 助手的启动指南

目标是让用户在自己的电脑上试用 AutoDiaries，不部署网站、不上传日记。先阅读根目录 `AGENTS.md`。

## 下载

仓库：<https://github.com/Starlightchaser/AutoDiaries>

使用 Git 克隆，或从 GitHub 的 Code → Download ZIP 下载并完整解压。选择独立、用户可写的目录，保留任何已有 `data/`。不要把另一个手账目录的数据覆盖到这里，也不要自动迁移开发者的私人数据。

## 运行条件

- Python 3.9+，使用标准库；运行不需要 pip、npm、模型 API Key 或账号。
- 现代桌面浏览器。Windows 10／11 是主要目标；macOS／Linux 的源码启动路径可用性需要在用户设备验证。
- Node 仅用于可选的 JavaScript 模型测试，不是用户运行依赖。

检查 Python 版本。如果用户尚未安装，说明需要 Python 及其官方来源 <https://www.python.org/downloads/>，按所在助手的权限流程安装，不关闭系统安全设置。

## Windows：提供双击入口

优先运行 `AutoDiaries.exe`。启动器依次尝试本地 Python 配置、项目 runtime／虚拟环境、PATH 和 Python launcher；找到 Python 后使用无窗口方式启动。

若未识别到已安装的 Python，可在本机新建 `python-path.txt`，填入 `pythonw.exe` 或 `python.exe` 的完整路径。这个文件已被 Git 忽略，禁止提交或分享其中的本机路径。也可设置仅本机使用的 `AUTODIARIES_PYTHON`。

`创建桌面快捷方式.exe` 是同一启动器的快捷方式入口；只有用户希望添加桌面入口时才运行。快捷方式指向当前文件夹，移动后需重新创建。

从源码重建 Windows 启动器可运行 `Build-Launcher.ps1`，使用 Windows .NET Framework 自带 C# 编译器。没有编译条件时保留仓库中现成的启动器。

## 从源码启动

在项目根目录运行：

```sh
python server.py --open
```

macOS／Linux 通常使用 `python3`。Windows 如有 Python launcher，也可用 `py -3 server.py --open`。

默认地址为 `http://127.0.0.1:18744`，只监听本机。运行后读取 `/api/ping`，应用标识应为 `AutoDiaries`；重复启动会复用相同应用的本地服务。不要终止端口上未经核实的进程。

不要打开防火墙端口、改为公网监听或上传 `data/`。源码启动产生的服务需要保持运行；Windows 用户日常可使用无窗口启动器。

## 隔离预览与可选配置

|变量|用途|默认|
|---|---|---|
|`AUTODIARIES_DATA_DIR`|指定独立的数据目录|项目根 `data/`|
|`AUTODIARIES_PORT`|本机服务端口|18744|
|`AUTODIARIES_PYTHON`|Windows启动器的Python路径|自动寻找|

预览和测试应使用独立数据目录及空闲端口。演示样例在 `scripts/create_demo.py`，只允许写入一个不存在或为空的演示目录；不要导入用户正式数据目录。

## 完成配置后

确认页面能打开、素材能显示、在独立测试目录中保存与重开正常。给用户说明：再次启动入口、数据目录、如何备份整个 `data/`、当前自动生成／语音／智能报告尚未提供。首次真实记录由用户自己创建。

## 故障排查

- 启动提示缺 Python：检查版本和路径，必要时配置本机 `python-path.txt`。
- 端口已占用：先核实服务身份；可换 `AUTODIARIES_PORT`，不擅自停止其他应用。
- 页面不能连接：检查服务是否运行、浏览器地址是否正确，查看本机 `autodiaries.log`。
- 保存失败：检查目标目录的写入权限和磁盘空间，保留现有数据再处理。
- 多窗口版本冲突：保留当前内容，在确认另一窗口保存后重新打开，避免覆盖。

日志、截图和备份可能包含个人内容。请求用户提供排错材料时，优先使用虚构样例和去除个人内容的错误信息。
