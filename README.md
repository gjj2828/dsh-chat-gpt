# chat-gpt · 图文问答预设

DeepSeek Harness（DSH）的独立 Agent 预设：简体中文问答、按需联网、主动搜索合适配图、附件分析及文档交付。它不是 ChatGPT 网页，也不包含模型账号或订阅。

## 已验证环境与范围

- Windows Desktop、DSH `0.3.0-rc.3`。清单声明 `engines.dsh: ^0.3.0-rc.3`；其他版本没有逐一验证。
- 用户已在该 Windows 桌面环境的新会话中验证图文问答。GitHub 安装、其他设备、macOS 和 Linux 尚未端到端验证。此预设依赖 Windows 版 DSH 提供的 PowerShell 执行器，不能宣称跨平台即装即用。
- 包名称为 `@gjj2828/dsh-chat-gpt`，是仅含声明的配置包；使用 Git 分发，`private: true` 阻止直接 npm publish，不影响从 Git 安装。

## 安装

1. 安装并配置 Windows 版 DSH，确保有可用模型和访问 GitHub 的 Git 环境。私有仓库需要访问授权；不要把凭据放进 URL。
2. 在 DSH 的 **插件 → 添加插件** 中输入以下 Git 地址：

   ```text
   git+https://github.com/gjj2828/dsh-chat-gpt.git
   ```

   如环境要求 SSH，可使用 `git@github.com:gjj2828/dsh-chat-gpt.git` 并自行配置 GitHub SSH 授权。GitHub 拉取和 bundle 激活可能受网络、版本或构建脚本审批影响；按 DSH 给出的状态和提示处理。上述安装流程尚未在新设备端到端验证。
3. 安装并启用下述配图依赖。查看插件状态是否已启用且成功加载。
4. 新建会话，选择 **chat-gpt** 并选择常用模型。图片理解需要支持图片输入的模型。

已有 `@local/dsh-chat-gpt` 或其他声明 `preset-chat-gpt` 的包时，**不要同时启用两份**：它们声明同一个预设 ID，可能冲突。先确认现有会话的需要，再用 DSH 插件管理器停用旧包并安装新包；旧会话会保留创建时的预设组合，后续恢复取决于预设仍可用。不要直接修改 DSH profile 文件。

可试试「网格布石膏找平是啥？」以及「1 英寸等于多少厘米？」。前者鼓励主动搜图，后者应直接回答。图片由第三方网站提供，可能失效、防盗链或与标题不符；应核实后使用，无法核实时以明确标注的示意图或文字替代。

## 依赖

本项目不声明运行时 npm `dependencies`，也不自动安装下列功能插件。它依赖 DSH 宿主和预设组合提供服务与工具：

- **必需：** DSH Desktop 本体、可用的模型及其配置；Windows PowerShell 执行器、shell 环境和工作区等 DSH 宿主服务。网络搜索还需要 DSH 已配置且可用的 Web 后端。
- **DSH 自带预设组件：** `@deepseek-ai/dsh-agent-preset`、`@deepseek-ai/dsh-persona`、`@deepseek-ai/dsh-latest-reminder`、`@deepseek-ai/dsh-tool-registry-native`、`@deepseek-ai/dsh-tool-web`、`@deepseek-ai/dsh-tool-skill`、`@deepseek-ai/dsh-tool-fs`、`@deepseek-ai/dsh-tool-pwsh`、`@deepseek-ai/dsh-tool-jobs`、`@deepseek-ai/dsh-tool-document`、`@deepseek-ai/dsh-tool-present`、`@deepseek-ai/dsh-compaction-basic` 和 `@deepseek-ai/dsh-command-compact`。这些组件由兼容的 DSH 安装提供，不由本包另行下载。
- **搜索实拍图片：** 单独安装并启用 `dsh-image-hunt`（当前验证环境为 `1.4.1`），需提供 `image_search`。本预设不允许图片批量下载工具。
- **图集和交互界面：** 单独安装并启用 `@changfenhuang/dsh-genui`（当前验证环境为 `0.21.0`），需提供 GenUI 的提示、技能与渲染功能。
- **Office 文档：** 宿主需要启用 DSH 的 Office skill、document 工具及 Office Kit。助手加载 `office` 技能后，文档渲染、转换和重算工具才会出现。图像页面阅读还需要支持图片的模型；远程工作区等场景有额外限制。
- **Python 文件处理：** 需要 DSH 宿主提供 `load_workspace_dependencies`、对应 Python 和所需库；不是所有 DSH 配置都提供。输出文件需要写入权限。
- **开发测试：** Node.js 和开发依赖 `js-yaml`，它不是运行时 npm 依赖。

工具白名单只是允许名称，并不会自动安装工具提供者。缺少某项依赖时，对应功能不可用，不能保证预设会自动替代。

## 安全与隐私

默认图像搜索会把检索词发送给外部服务，浏览器加载图片时也会访问图源。请不要把敏感信息放入搜索词；可以在提问时要求不联网。配置提示词不是安全边界：PowerShell 有通用执行能力。建议日常使用工作区写入权限并开启询问审批，不要默认给予完全权限。Office 原生解析器以本机用户权限运行，不受 PowerShell 沙箱限制，只打开可信文件。

## 测试与维护

从源码检出后，安装开发依赖并运行：

```powershell
npm install --include=dev
npm test
```

测试覆盖声明结构、技能排除、工具名称、文案和图标约束；当使用 DSH Desktop 的 Electron Node 模式及其运行时环境变量执行时，也会离线校验组件配置和工具过滤器。它们不是实际联网、GitHub 安装、新会话模型行为或图像加载的端到端测试。

本地路径安装通常链接原目录，请勿随意移动；Git 安装由 DSH 管理。需要回退时，在插件管理中禁用或移除 `@gjj2828/dsh-chat-gpt`，并先确认已绑定该预设的会话不再依赖它；不要删除其他共享插件。仓库尚未声明开源许可证，公开托管不等于授予开源使用许可。
