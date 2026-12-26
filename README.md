# 墨栈 2.0

**落笔成文，积墨成栈。** 面向技术博客作者的 Windows 写作工作台，支持富文本、代码高亮、智能题解、个性化皮肤与本地草稿。

![墨栈分栏创作空间](preview.png)

## 下载和使用

- [Windows x64 安装程序](distribution/墨栈-2.0.0-安装程序-x64.exe) · [SHA-256 校验值](distribution/SHA256.txt)
- [使用说明](使用说明.md) · [图文手册 PDF](distribution/墨栈2.0-使用说明书.pdf)
- [六支功能演示](distribution/宣传片) 涵盖创作空间、八种皮肤、写作猫与特效、AI 助手、代码题解、封面与发布。片中 AI 回答使用预设示例。

安装前请备份草稿并关闭旧版。需要 Windows 10 或 11 x64 和 WebView2 Runtime。安装程序未签名。

## 本地开发

进入 studio 目录，使用 Node.js 22.19 或更高版本和 npm 启动网页工作台。

~~~sh
cd studio
npm ci
npm start
~~~

浏览器访问 http://127.0.0.1:43192/ 。若桌面版已运行，请先关闭，或设置 CSDN_STUDIO_PORT 和 CSDN_STUDIO_HOME 使用独立端口与数据目录。

studio/web 包含前端与已打包的编辑器，studio/lib 包含模型、文章与存档服务。desktop 存放 Windows 宿主源码及 NSIS 脚本。compile.ps1 是原构建流程的编译阶段，依赖预备好的运行时、WebView2 SDK、编译器和构建变量，不能单独运行。

## 隐私

草稿默认保存在本机。调用 AI 时会将相关正文、截图或偏好发给所选服务。请自行配置可信的模型服务，不要提交个人配置、密钥或草稿。
