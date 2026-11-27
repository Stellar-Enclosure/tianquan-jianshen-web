# 固定后端权限清单

`backend-manifest-v1.json` 是天权剑身 Java producer 的已校验 FULL 快照，供单仓前端构建生成 API 和字段引用。其 producer 为 `tianquan-jianshen-java`，源提交为 `32c707fbd3a2282f2e78ec32c309e52dd8810db3`，来自该提交 Admin 模块生成的 `META-INF/permissions/manifest-v1.json`。

构建工具按 `permission-manifest.config.json` 校验语义摘要 `3e63e38a8ad984276d4ed39f99b008557a840c8f507972dd9749db2970f0b297`。更新这份快照时，应同时审核后端权限变化与前端引用绑定。
