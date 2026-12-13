import './tokens.css'
import './globals.css'
import './screen-specs.css'
import './product-ui.css'
import './shell.css'
import './components/ui/ui.css'
import React, { Suspense } from 'react'
import { fontVariables } from './fonts'

export const metadata = {
  title: 'Hanoi Artisan Bridge — Nền tảng Kết nối Làng nghề Hà Nội',
  description: 'Hệ sinh thái kết nối các nghệ nhân làng nghề truyền thống Hà Nội với các công ty du lịch quốc tế và địa phương.',
}

import SessionHeader from './components/SessionHeader'
import ToastProvider from './ui-v3/Toast'
import NavProgress from './components/NavProgress'

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="vi" className={fontVariables}>
      <body>
        <ToastProvider>
          <SessionHeader />
          <Suspense fallback={null}><NavProgress /></Suspense>
          <div id="page-content">{children}</div>
        </ToastProvider>
      </body>
    </html>
  )
}
