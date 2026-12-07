# 开发与验证

## 项目结构

`server.py` 使用 Python 标准库提供本机文件存储与接口；`public/` 是无构建步骤的 HTML、CSS 和 ES Modules。`Launcher.cs` 是可审阅、可重建的 Windows 启动器；`launch.py` 负责无窗口启动和本机错误日志。

运行无需安装 Python 包。字体和 html2canvas 随项目离线保存。

核心前端模块：`journal.js` 页面与交互、`rich-text.js` 文字分段、`bookmarks.js` 导航纸签、`backgrounds.js` 雨窗、`assets.js` 素材、`snapshots.js` PNG与提示词、`search.js` 当前周检索。

数据仍按周组织，图片集中引用。有关文件位置、备份和隐私见 [DATA_AND_PRIVACY.md](DATA_AND_PRIVACY.md)。配置与隔离预览见 [AI_SETUP.md](AI_SETUP.md)。

## 检查

在项目根运行：

```sh
python -m unittest test_storage -v
node test_model.mjs
node test_editor_model.mjs
python scripts/audit_release.py
```

Python 接口测试使用临时数据目录和随机端口，不修改用户记录。JavaScript 测试需要 Node，仅测试日期、富文本、纸签和检索模型；用户运行不需要 Node。

Windows 启动器可通过 `Build-Launcher.ps1` 重建。发布前检查空白数据目录可启动、已有记录不被覆盖、README 的已有／未来功能描述与实际一致。

## 本机接口概览

所有写接口校验本机来源与会话令牌；令牌不写入仓库。接口不是公开网络API。

|路径|用途|
|---|---|
|`GET /api/ping`|应用与版本标识|
|`GET /api/init`|素材、周索引、纸签和设置|
|`GET /api/weeks/{周一}`|正式周与恢复草稿|
|`POST /api/weeks/{周一}`|保存、版本冲突检查、备份与空白页过滤|
|`POST /api/drafts/{周一}`|草稿写入／丢弃|
|`GET /api/search?q=`|已保存记录文字检索|
|`POST /api/assets`|导入本地位图|
|`POST /api/assets/manage`|素材重命名、隐藏和恢复|
|`POST /api/settings`|背景设置|
|`POST /api/snapshots`|保存PNG及可选分析提示词|

模型变化请保持旧数据兼容，新增自动能力请更新路线图状态。计划中的自动排版、统计元素与报告尚无生产接口；不要把现有手动组件、快照提示词描述成已完成的自动 AI 服务。

## 公开演示

`python scripts/create_demo.py --output .preview-data` 创建虚构记录，只接受不存在或空的目录。以 `AUTODIARIES_DATA_DIR` 指向它进行预览，正式用户默认从空白开始。

演示输出目录和运行日志都不属于发布文件。README 截图仅使用演示内容。
