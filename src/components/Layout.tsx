import { Outlet } from 'react-router-dom'
import Navbar from './Navbar'
import Footer from './Footer'
import { usePageview } from '../lib/track'

export default function Layout() {
  usePageview()
  return (
    <div className="min-h-screen flex flex-col bg-surface-light dark:bg-surface-darker">
      <Navbar />
      <main className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  )
}
