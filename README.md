# 墨栈 2.2.1 · 沉境

**落笔成文，积墨成栈。** 墨栈是一款面向技术博客作者的 Windows 写作工作台，支持本地草稿、富文本编辑、AI 写作和 C++ 编程。

![极夜星河代码编辑器](distribution/极夜星河-编辑器.png)

## 下载和使用

- [前往 Releases 下载 Windows x64 安装程序](https://github.com/Greedybear-bot/Mozhan/releases) · [SHA-256 校验值](distribution/SHA256.txt)
- [桌面版使用说明](桌面版使用说明.md) · [沉境使用指南](沉境使用指南.md) · [极夜星河动态预览](distribution/极夜星河-动态预览.mp4)

安装前请备份草稿并关闭旧版。需要 Windows 10 或 11 x64 和 WebView2 Runtime。安装程序未签名。

## 这一版可以做什么

- 将光标放在代码块内，按 Alt+Enter 展开编辑器。按 Esc 返回正文，Ctrl+S 保存整篇草稿。
- 点击编辑器右下角的「极夜星河」调节亮度和极光流速。代码后方的背景会随行长自动压暗。
- 配置 MinGW-w64 G++ 后，桌面版支持编译运行 C++、查看错误位置、跳转定义和重命名。只运行你信任的代码，程序具有当前用户权限。
- 在沉浸中心选择写作主题、键盘音效和专注模式。AI 功能需要自行配置模型服务。

## 早期版本资料

[2.0 使用说明](使用说明.md) · [图文手册](distribution/墨栈2.0-使用说明书.pdf) · [六支功能演示](distribution/宣传片)

## 本地开发

进入 studio 目录，使用 Node.js 22.19 或更高版本和 npm 启动网页工作台。

~~~sh
cd studio
npm ci
npm start
~~~

浏览器访问 http://127.0.0.1:43192/ 。若桌面版已运行，请先关闭，或设置 CSDN_STUDIO_PORT 和 CSDN_STUDIO_HOME 使用独立端口与数据目录。

studio/web 包含前端与已打包的编辑器，studio/lib 包含模型、文章与存档服务。desktop 存放 Windows 宿主源码及 NSIS 脚本。compile.ps1 是原构建流程的编译阶段，依赖预备好的运行时、WebView2 SDK、编译器和构建变量，不能单独运行。

展开式代码编辑器源码在 codekit 目录。重新构建时从仓库根目录运行以下命令。

~~~sh
cd codekit
npm ci
npx esbuild editor.mjs --bundle --format=esm --minify --outfile=../studio/web/code-studio.js --legal-comments=linked
node license.mjs
~~~

桌面版运行目录需包含 engine/node.exe 和 engine/clangd/bin/clangd.exe，并保留 clangd 的 lib 目录。2.2.1 安装程序已包含 Node.js 和 clangd 23.1.0。G++ 由本机提供。

## 隐私

草稿默认保存在本机。调用 AI 时会将相关正文、截图或偏好发给所选服务。请自行配置可信的模型服务，不要提交个人配置、密钥或草稿。
