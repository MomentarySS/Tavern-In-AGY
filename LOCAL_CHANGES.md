# Local Fork Changes (`local/theme-switcher`)

本文件独立记录本 fork（`origin`）相对原上游（`upstream`: `FACK-ANTHROPEEC/Tavern-In-AGY`）的所有差异与版本区分规则。之所以独立建档而不写在 `PROGRESS.md`，是为了避免每次合入上游发版时产生文档冲突。

## 1. 与上游的区分规范

- **版本号格式**：`<上游版本号>-local.<本地修订号>`
  - 示例：`0.11.0-local.1` 表示基于上游 `v0.11.0` 的第 1 版局部定制。
  - **为什么不用 `0.11.1` / `0.12.0`**：避免和上游正式发版撞号。
  - **为什么不用 `+local.1`**：build metadata 在部分 UI/校验里会被忽略；`-local.1` 在侧栏底部、插件清单、`package.json` 和安装日志中都会完整显示。
- **版本号必须同步的 5 处**（`tests/version-mismatch.test.ts` 会校验前 4 处严格相等；`npm run bump -- <新版本号>` 一条命令改齐 5 处并回读自验）：
  1. `package.json` → `"version"`
  2. `package-lock.json` → 根 `version` 与 `packages[""].version`
  3. `plugin/plugin.json` → `"version"`
  4. `src/agy/mcp-server.ts` → `export const RUNTIME_VERSION`
  5. `src/ui/App.tsx` → `const UI_VERSION`
- **分支与标签**：
  - `main`：尽量保持与 `upstream/main` 同步，只做 fast-forward。
  - `local/theme-switcher`：当前本地定制分支，只保留本文件列出的定制改动。
  - 本地 tag 可用 `v0.11.0-local.1` 标记，不覆盖上游 `v0.11.0`。

## 2. 合并上游的标准流程

```bash
git fetch upstream --tags
git checkout local/theme-switcher
git merge upstream/main          # 遇到版本冲突时保留最新上游号 + -local.1
npm run bump -- <新上游号>-local.1   # 一次改齐 5 处版本号并回读自验
npm run gate                     # typecheck（含 UI strict）+ 全量 Vitest（含 version-mismatch）+ 构建
npm run install:plugin
```

## 3. 版本记录

### `0.11.0-local.1`（2026-12-21，基于 `upstream/main` `20af8fe` / `v0.11.0`）

相对上游 `v0.11.0` 的全部定制改动（共 9 个文件，核心功能集中在 UI 主题与工程检查）：

1. **多主题切换器 + `rgba` 语义变量化**（`4e3d020`）
   - `src/ui/App.tsx`（+50）：顶栏新增主题切换下拉（`dark` / `contrast` / `eye` / `paper`）与偏好持久化。
   - `src/ui/styles.css`（+193 / -21）：将散落的 `rgba(...)` 全部收敛为 `:root` / `:root[data-theme=...]` 语义变量，补齐 4 套主题配色。
2. **默认 `dark` 主题弱文字对比度提升**（`12f996c`）
   - `src/ui/styles.css`：
     - `--ink-text-muted`: `#7c7467` → `#988e7e`（bg 上 3.88 → 5.54:1，surface 上 3.60 → 5.14:1）
     - `--ink-text-dim`: `#5e584e` → `#8a8071`（bg 上 2.54 → 4.61:1，surface 上 2.36 → 4.27:1）
3. **补齐前端 TypeScript 检查**（`12f996c`）
   - 新增 `tsconfig.ui.json`（覆盖 `src/ui/**/*`，`strict: true`，`noEmit: true`）。
   - `package.json` 的 `typecheck` 改为 `tsc --noEmit && tsc -p tsconfig.ui.json --noEmit`。
4. **文档表述修正**（`12f996c`）
   - `README.md`：第 18 行改为明确说明注册了 `Stop` 钩子（`src/agy/hook-stop.ts`），仅用于写手子智能体纯文本模式的单次落盘回执，非无人自动续跑循环。
5. **本地 fork 版本号与变更记录**（当前版本）
   - 5 处版本号统一标记为 `0.11.0-local.1`。
   - 新增本文件 `LOCAL_CHANGES.md`。

### `0.11.0-local.2`（2026-12-21，基于 `upstream/main` `20af8fe` / `v0.11.0`）

相对 `0.11.0-local.1` 的定制改动（仅开发工具链，**不改变任何运行时行为**）：

1. **`npm run bump` 版本号一键同步**（`scripts/bump-version.mjs`）：一条命令改齐上述 5 处版本号，改后逐文件回读自验；传当前版本号时幂等跳过。§1 与 §2 的合并流程已同步引用。
2. **fork 分支接入 CI**：`.github/workflows/ci.yml` 的 `push` 触发分支由 `[main, dev]` 扩为 `[main, dev, "local/**"]`，并新增 `workflow_dispatch` 手动触发入口，使 `origin/local/*` 分支的推送也走 typecheck + test + build 全闸门、可随时手动重跑；`pull_request` 触发分支保持不变。
3. **新增 `npm run gate` 汇总闸门**：`package.json` 新增 `gate` = `npm run typecheck && vitest run && npm run build`；本文 §2 的合并上游流程已同步改为单条 `npm run gate` + `npm run install:plugin`。
4. **500 楼浸泡闸门（`tests/soak-500f.test.ts` + `npm run soak`）**：合成 500 楼 JSONL 档案，锁定长程路径的行为与耗时回归——150k 上下文预算填充（标准 / token 收紧 / byte 收紧 / 记忆窗口四种模式）、租约指纹（追加不退役、改楼退役、内容键稳定）、世界书扫描与冷却去重（6 楼缓冲命中、预算截断、冷却过期再放行）、回滚重索引与 500 楼追加速度。耗时上限按 10 倍实测值宽松设定，只抓 O(n²) 级回归；整文件 1.4s，常驻全量套件与 CI。
5. **补齐两个无测试模块的单测（`tests/mvu-status-formatter.test.ts` 20 例 + `tests/prompt-padding-corpus.test.ts` 3 例）**：前者锁定 MVU 状态展示管线的标量格式化、`*_本次/_累计` 等配对徽章折叠、`$meta`/`$`/`_` 键与数组哨兵清洗、`{{user}}`/`{{char}}` 去重与改名、子对象提升分区与 Markdown 渲染；后者锁定内置校准语料库的形状不变量（唯一 id/title、无 NUL、CJK+英文混编、10KB–500KB 总量界）。
6. 版本号 5 处统一标记为 `0.11.0-local.2`。

### `0.14.5-local.1`（2026-12-26，基于 `upstream/main` `ced6ab8` / `v0.14.5`）

合入上游 `v0.11.1` → `v0.14.5`（44 个提交，107 个文件，含 Companion Web PWA、原子安装/卸载管线、140MB+ 分片传输、Rewrite 引擎、ST API 代理与 Git/URL 扩展管理器、384 MiB 分块上传、embeddings/rerank 代理）：

1. **冲突处理**：
   - `package.json`：保留双方脚本（`install:plugin` 切为上游 `scripts/install.mjs`，同时保留 `install:local` / `uninstall:plugin` / `build:release` / `bump:version` 及本地 `typecheck` 含 UI strict、`gate`、`bump`、`soak`）。
   - `scripts/bump-version.mjs`：保留本地版（同步 5 处版本号并带改后回读自验）。
   - `README.md`：采用上游重写版本。
   - `package-lock.json`：采用上游版本后执行 `npm install` 与 `npm run bump`。
   - `plugin/plugin.json`、`src/agy/mcp-server.ts`（`RUNTIME_VERSION` 随上游移至顶部）、`src/ui/App.tsx`（`UI_VERSION`）：统一同步为 `0.14.5-local.1`。
2. **保留的本地定制**：4 套主题切换器、`src/ui/styles.css` 语义变量与弱文字对比度、`tsconfig.ui.json` strict 检查、500 楼浸泡闸门、`mvu-status-formatter` 与 `prompt-padding-corpus` 单测、`.github/workflows/ci.yml` 的 `local/**` 分支触发。
3. **待跟进（非阻断）**：上游新增的 `src/ui/styles.css` `.companion-*` 区块与 `src/ui/companion-mobile.css` 含少量硬编码 `rgba(...)` 与色值，后续按需收敛到主题变量以优化 `paper` 亮色主题观感。
