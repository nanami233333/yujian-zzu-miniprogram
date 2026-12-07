# 遇见郑大 — 后端代理服务

微信小程序无法直接将校园网域加入 `request合法域名`，也无法直接运行原生认证通信库，因此需要部署本轻量化代理服务并绑定己方 HTTPS 域名。

## 快速启动

```bash
cd server
python3 fetch_native.py
PORT=8080 python3 app.py
```

### Docker 部署

```bash
cd server
docker build -t yujian-zzu-backend .
docker run -d --name yujian-zzu-backend -p 8080:8080 yujian-zzu-backend
```

配合 [nginx.example.conf](nginx.example.conf) 配置 HTTPS 后，在微信公众平台后台将对应域名加入 `request合法域名`。

## 环境变量

- `HOST`: 监听地址，默认 `0.0.0.0`
- `PORT`: 监听端口，默认 `8080`
- `ZZU_SESSION_TTL`: 会话过期时间（秒），默认 `7200`
- `BACKEND_API_TOKEN`: 可选全局 Bearer 鉴权密钥
- `ZZU_LIB_PATH`: 手动指定原生动态库路径
