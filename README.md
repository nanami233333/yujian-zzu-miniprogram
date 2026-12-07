# 遇见郑大（微信小程序）

郑州大学校园助手微信小程序，使用 TypeScript 编写，内置本地演示数据模式与独立 HTTPS 后端代理方案。

## 目录结构

- `miniprogram/`：微信小程序前端源码
  - `pages/home`：主页（一卡通余额、置顶宿舍电表、今日课程）
  - `pages/timetable`：周视图与多学期课程表
  - `pages/services`：校园服务聚合入口
  - `pages/eas`：本科教务二级功能导航
  - `pages/electricity`：宿舍四级联动绑房与电费充值
  - `pages/login`：校园统一身份认证与短信二次验证接入
  - `pages/settings`：应用配置与关于页
  - `pages/theme`：深浅模式与多色系主题配置
- `server/`：独立 Python 校园代理后端（需部署至自己的 HTTPS 域名服务器）

## 在微信开发者工具中预览

1. 直接使用微信开发者工具打开本项目根目录，即可进入内置的「本地演示模式」预览完整页面交互。
2. 如需连接真实校园数据：
   - 按 [server/README.md](server/README.md) 部署后端代理服务并配置 HTTPS。
   - 在微信小程序公众平台后台将该 HTTPS 域名添加到 `request合法域名`。
   - 在小程序「设置 → 后端服务与账号切换」填写服务器地址并登录校园统一认证账号。
