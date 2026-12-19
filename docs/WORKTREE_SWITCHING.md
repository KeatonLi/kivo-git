# 在多个工作树之间切换

假设你正在 `r20261215` 上修改发布配置，另一个开发任务在独立目录里使用 `feature/canvas`。可以在 History 中搜索 `canvas`，然后根据目的选择操作。

| 想做什么 | 怎么操作 | 哪些状态会变化 |
| --- | --- | --- |
| 只看提交历史 | 单击分支 | 只改变 History 的筛选 |
| 查看另一个目录中的未提交文件 | 右键分支，选择 **Review Worktree**，再打开 **Uncommitted files** | 按需只读检查目标工作树 |
| 去已有目录开发 | 点击分支旁的文件夹图标，或在 **Switch** 里选中目标后回车 | 打开已登记的目录，两个工作树各自保留原有文件和索引 |
| 当前窗口里有 AI 终端在跑 | 右键分支并选择 **Open in New Window** | 保留当前窗口，在新窗口请求打开目标目录 |
| 想在当前目录检出分支 | 双击分支、按 Alt+Enter，或点 **Switch to branch** | 重新查询 Git，再按占用情况决定是否弹窗 |
| 返回刚才的工作树 | 点 **Switch** 旁的左箭头，或运行 **Kivo Git: Previous Worktree** | 重新验证上一次切换的来源，首次使用会打开选择器 |

## 分支已被占用

尝试检出时，Kivo 会显示实际的本地分支名和已经使用它的目录。远端分支只有在对应的同名本地分支确实跟踪它时，才会沿用该本地分支。

- **Open Existing Worktree** 打开已有目录。默认复用普通单文件夹窗口。保存过的工作区和多根工作区默认使用新窗口。设置 `ideaGit.worktreeOpenMode` 为 `newWindow` 可始终优先打开新窗口。复用窗口会重新加载工作区，运行中的任务可能中断。
- **Checkout Anyway** 仅在这一次原生弹窗确认后执行 `git switch --no-overwrite-ignore --ignore-other-worktrees -- <branch>`。当前目录中能安全保留的改动会随分支切换。Git 检测到文件会被覆盖时中止操作，不会自动暂存、重置或清理工作树。
- **Cancel** 或 Esc 关闭弹窗，保持当前检出状态。

**两个工作树共用同一分支时，任一目录提交、变基或重置都会移动共享的分支引用。** 另一目录的索引和文件不会自动同步。若 AI 仍在写入，优先打开现有工作树，或为另一项任务创建独立分支。

## 快速选择器

| 命令 | macOS | Windows 和 Linux |
| --- | --- | --- |
| Kivo Git: Switch Worktree… | ⌘K，接着 ⌘⌥W | Ctrl+K，接着 Ctrl+Alt+W |
| Kivo Git: Previous Worktree | ⌘K，接着 ⌘⌥P | Ctrl+K，接着 Ctrl+Alt+P |

选择器按分支和路径过滤，标题栏显示来源，最近切换过的目录优先。选中一行后可看到改动数量或冲突数量。右侧按钮可换一种窗口模式打开、只读审查或复制路径。分离 HEAD 的工作树显示缩写哈希。没有数据时显示状态不可用，不推断 AI 是否正在运行。

## 实现与验证

- 只记录仓库与工作树登记标识，最多保留 24 个最近目标。重新打开时只信任 Git 最新登记的路径。工作树移动后会解析新位置，已删除的登记会被过滤。历史筛选、选择和提交草稿继续按根目录隔离。
- 选择器只在高亮稳定 180 毫秒后检查这一行。每批后台工作树验证和变动计数各自最多同时处理 3 个目录。切换请求有独立的根目录和请求编号，超时后丢弃迟到的结果。正在执行的 Git 写入不设前端超时。
- 再次检出前复查分支、目标提交、占用路径、来源 HEAD 和 Git 文件状态。工作树被移走、目标提交改变、文件状态变化或登记无法验证时，要求重新选择。未向 Webview 开放直接强制检出的消息。
- 交互参考 [vs-idea-gittool 的工作树操作](https://github.com/PGshen/vs-idea-gittool/blob/master/src/features/ops/worktrees.ts)。Kivo 使用自身的 Git 客户端、审查逻辑与 VS Code 原生确认框。
- `npm test` 覆盖 14 个工作树、跨目录返回、目录移动、文件保护、重复点击与三种选择。安装 Playwright 和 Chromium 后用 `npm run test:webview` 核对鼠标、键盘、菜单和重试。用 `npm run test:extension` 验证 VS Code 宿主命令注册。
