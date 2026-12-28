# agefans Enhance Touch

面向安卓平板等触屏设备的 agefans-enhance 分支，提供触屏手势、自动换集、画中画、历史记录、断点续播和弹幕。

## 网站适配列表

- [agefans](http://www.age.tv)
- [bimiacg](http://www.bimiacg14.net)
- [次元城](https://www.cycani.org)
- [稀饭动漫](https://next.xifanacg.com)
- [Anime1](https://anime1.me)
- [girigiri 爱](https://anime.girigirilove.com/)
- [吐槽弹幕网](https://www.tucao.my/)
- [独立播放器](https://ironkinoko.github.io/agefans-enhance/)

**请使用 <kbd>?</kbd> 键查看脚本信息与快捷键**

**请使用 <kbd>?</kbd> 键查看脚本信息与快捷键**

**请使用 <kbd>?</kbd> 键查看脚本信息与快捷键**

## 特性

替换播放器，实现以下功能

- 弹幕与本地 IndexedDB 缓存。上游请求失败时自动读取本地缓存，可在弹幕搜索面板的「本地弹幕缓存」里开关兜底或清空缓存。
- 画中画
- 自动换集
- 超多快捷键，支持自定义
- 调整播放器外边框，适配视频比例
- 记录播放位置，自动续播
- 可以按 <kbd>?</kbd> 键调出脚本信息窗口，查看**视频信息**与**快捷键**
- 多站点适配，可搜索相同视频资源/种子

## 安装

- **触屏版**　打开 [GitHub 安装链接](https://raw.githubusercontent.com/bydbot/agefans-enhance/touch-dist/index.user.js)，在 Tampermonkey 中确认安装。本地依赖就绪后运行 `pnpm run build` 可生成构建产物。
- **原版**　可从 [Greasy Fork](https://greasyfork.org/scripts/424023) 或 [GitHub](https://github.com/IronKinoko/agefans-enhance/raw/gh-pages/index.user.js) 安装。原版和触屏版在同一站点选装其一。
- **R2 弹幕归档（可选）**　需要上传或导出 XML 时，从 [GitHub](https://raw.githubusercontent.com/bydbot/agefans-enhance/r2-archive/agefans-r2-archive.user.js) 单独安装归档脚本。打开弹幕搜索面板的「R2 归档」设置，通过连接测试后即可启用自动上传。

## 权限声明

1. `GM_xmlhttpRequest`

   - 脚本会请求有限的网络权限。仅用于访问弹幕查询功能需要链接到的 **agefans-ddp-danmaku.plana.love** 域名（自建缓存代理，数据来自 [弹弹 play](https://www.dandanplay.com/)）
   - 你可以从 **脚本编辑/设置/XHR 安全** 中管理网络权限

2. `GM_getValue`, `GM_setValue`

   - 脚本会使用本地存储功能，用于在不同页面间保存 **播放器配置** 与 **agefans 历史浏览记录**

3. `@include`

   - 脚本还匹配了 **agefans** 以外的一些链接，用于提供相同视频资源搜索功能

## 预览

![预览图片](https://raw.githubusercontent.com/IronKinoko/asset/master/agefans-enhance/preview.jpg)

## 特别鸣谢

[弹弹 play](https://www.dandanplay.com/) 提供弹幕服务
