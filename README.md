[English](README.en.md) | 简体中文

# dsh-session-set

一个可以删除 DSH 归档会话的插件，支持还原、清空会话缓存。

## 截图

<p align="center">
  <img src="assets/screenshot-entry.png" alt="侧栏“工作区”标题旁的回收站入口" width="360">
</p>

<p align="center">
  <img src="assets/screenshot-panel.png" alt="回收站面板：搜索、工作区筛选、还原与删除" width="620">
</p>

## 安装

```bash
dsh plugin --profile desktop add dsh-session-set
```

安装后默认启用，无需额外配置。

## 使用

- **入口**：侧栏“工作区”标题行最右侧的垃圾桶图标，右上角实时显示已归档会话数角标（0 时隐藏），点击打开回收站面板
- **还原**：把归档会话放回所属工作区的侧栏列表
- **彻底删除**：二次确认后清空该会话的对话记录与磁盘缓存；主会话的隐藏子会话（subagent / side）会级联删除，rewind 与普通 fork 保留
- **批量操作**：支持全选与多选批量还原 / 批量删除
- **会话专属目录清理（可选）**：若会话在其工作区目录下创建了带 `.session` 标记的专属目录（标记内记录该会话 ID），彻底删除的确认弹窗会默认勾选“同时清理会话专属目录”，可取消勾选；没有匹配目录时该选项不显示。其他工作区产物文件一律不触碰
- 彻底删除会同步清理工作区会话记账、置顶 / 归档引用与投影缓存；回收站列表、搜索与工作区筛选跟随界面语言设置

## 设置

插件无配置项。界面语言跟随 DSH 语言设置（中文 / English）。

## 更新

### v0.3.3
- 兼容 DSH 0.4.0-rc.1：升级 DSH 后插件不再因版本声明被禁用

### v0.3.2
- 界面文案适配 DSH 支持的全部 8 种语言（中文、English、日本語、Español、Français、Deutsch、Русский、Português），随设置即时切换
- UI 文案拆分为独立的 strings.json 配置表，由宿主路由下发

### v0.3.1
- 删除确认弹窗的“同时清理会话专属目录”在发现匹配目录时默认勾选，无匹配目录时不显示
- 会话专属目录标记支持更多键名写法（`DSH_SESSION_ID=`、`session_id:`、`session=` 等）
- 运行中 / 打开状态的归档会话删除前先安全收尾（取消任务、等待空闲、关闭写入句柄）再删除

更早版本见 [Releases](https://github.com/1010231693/dsh-session-set/releases)。

## 许可证

[MIT](LICENSE) © 2026 1010231693
