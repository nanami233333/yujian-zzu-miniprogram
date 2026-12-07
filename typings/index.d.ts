/// <reference path="./types/index.d.ts" />

interface IAppOption {
  globalData: {
    userInfo?: WechatMiniprogram.UserInfo
    themeMode: 'system' | 'light' | 'dark'
    seedColor: string
  }
}
