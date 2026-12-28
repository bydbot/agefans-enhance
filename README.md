# userscript

个人油猴脚本集中存放目录。

## agefans Enhance Touch

触屏版播放器提供手势操作、续播和弹幕。弹幕缓存在当前站点的 IndexedDB 中，上游请求失败时可读取本地缓存。弹幕搜索面板的「本地弹幕缓存」可管理兜底开关和缓存。

在 Tampermonkey 中打开 [触屏版安装链接](https://raw.githubusercontent.com/bydbot/agefans-enhance/touch-dist/index.user.js)。源码与本地构建说明见 [触屏版 README](https://github.com/bydbot/agefans-enhance/tree/touch)。

## `agefans-r2-archive.user.js`

可与 agefans-enhance 原版或触屏版搭配使用。归档脚本在播放器加载当前集弹幕后获取原始弹幕，支持 gzip 上传、冷却期去重和本地 XML 导出。

1. 在 Tampermonkey 中打开 [归档脚本安装链接](https://raw.githubusercontent.com/bydbot/agefans-enhance/r2-archive/agefans-r2-archive.user.js) 并确认安装。
2. 在弹幕搜索面板或 Tampermonkey 菜单打开「R2 归档」设置。填写归档 Worker 地址和 Token，通过「测试连接」后启用自动上传并保存。
3. 加载弹幕后，也可手动「归档当前集」或「导出 XML」。XML 可拖入播放器离线使用。

从旧触屏版迁移时，在独立脚本里重新填写归档设置。已缓存的弹幕和本地兜底开关会继续保存在原处。
