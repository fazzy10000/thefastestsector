import { BrowserRouter, Routes, Route } from 'react-router-dom'
import ScrollToTop from './components/ScrollToTop'
import Layout from './components/Layout'
import AdminLayout from './components/AdminLayout'
import ProtectedRoute from './components/ProtectedRoute'
import { AuthProvider } from './hooks/useAuth'
import Home from './pages/Home'
import ArticlePage from './pages/ArticlePage'
import CategoryPage from './pages/CategoryPage'
import SearchPage from './pages/SearchPage'
import About from './pages/About'
import Contact from './pages/Contact'
import StandingsPage from './pages/StandingsPage'
import QuizzesPage from './pages/QuizzesPage'
import QuizPage from './pages/QuizPage'
import SchedulePage from './pages/SchedulePage'
import AdminLogin from './pages/admin/AdminLogin'
import Dashboard from './pages/admin/Dashboard'
import ArticleEditor from './pages/admin/ArticleEditor'
import AdminSettings from './pages/admin/AdminSettings'
import MediaLibraryPage from './pages/admin/MediaLibraryPage'
import AuthorManager from './pages/admin/AuthorManager'
import MeetTheTeamPage from './pages/admin/MeetTheTeamPage'
import TeamManager from './pages/admin/TeamManager'
import ApplicationsPage from './pages/admin/ApplicationsPage'
import ImportPage from './pages/admin/ImportPage'
import QuizList from './pages/admin/QuizList'
import PollList from './pages/admin/PollList'
import GamesAdmin from './pages/admin/GamesAdmin'
import QuizEditor from './pages/admin/QuizEditor'
import PollEditor from './pages/admin/PollEditor'
import SEODashboard from './pages/admin/SEODashboard'
import SitemapPage from './pages/admin/SitemapPage'
import StatsPage from './pages/admin/StatsPage'
import AdsPage from './pages/admin/AdsPage'
import NewsletterList from './pages/admin/NewsletterList'
import NewsletterEditor from './pages/admin/NewsletterEditor'
import InviteSignup from './pages/admin/InviteSignup'
import ForgotPassword from './pages/admin/ForgotPassword'
import ResetPassword from './pages/admin/ResetPassword'
import NotFound from './pages/NotFound'
import SectorSweep from './pages/SectorSweep'
import InteractivePage from './pages/InteractivePage'
import PollPage from './pages/PollPage'
import GamesPage from './pages/GamesPage'
import Join from './pages/Join'
import Privacy from './pages/Privacy'
import Policies from './pages/Policies'
import Unsubscribe from './pages/Unsubscribe'
import EditorialPolicy from './pages/EditorialPolicy'
import CorrectionsPolicy from './pages/CorrectionsPolicy'
import Terms from './pages/Terms'
import AuthorPage from './pages/AuthorPage'
import TeamMemberPage from './pages/TeamMemberPage'
import PillarPage from './pages/PillarPage'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
        {/* Public pages */}
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/article/:slug" element={<ArticlePage />} />
          <Route path="/author/:authorId" element={<AuthorPage />} />
          <Route path="/team/:memberId" element={<TeamMemberPage />} />
          <Route path="/category/:category" element={<CategoryPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/standings" element={<StandingsPage />} />
          <Route path="/quizzes" element={<QuizzesPage />} />
          <Route path="/quiz/:slug" element={<QuizPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/join" element={<Join />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/policies" element={<Policies />} />
          <Route path="/editorial-policy" element={<EditorialPolicy />} />
          <Route path="/corrections-policy" element={<CorrectionsPolicy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/unsubscribe" element={<Unsubscribe />} />
          <Route path="/sector-sweep" element={<SectorSweep />} />
          <Route path="/interactive" element={<InteractivePage />} />
          <Route path="/interactive/polls/:slug" element={<PollPage />} />
          <Route path="/interactive/predictions/:slug" element={<PollPage />} />
          <Route path="/interactive/:section" element={<InteractivePage />} />
          <Route path="/games" element={<GamesPage />} />
          <Route path="/games/:gameId" element={<GamesPage />} />
          <Route path="/circuits/:slug" element={<PillarPage />} />
          <Route path="/:series/drivers/:slug" element={<PillarPage />} />
          <Route path="/:series/drivers" element={<PillarPage />} />
          <Route path="/:series/teams/:slug" element={<PillarPage />} />
          <Route path="/:series/teams" element={<PillarPage />} />
          <Route path="/:series/races/:slug" element={<PillarPage />} />
          <Route path="/:series/races" element={<PillarPage />} />
          <Route path="/:series/standings" element={<PillarPage />} />
          <Route path="/:series/calendar" element={<PillarPage />} />
          <Route path="/:series/archive/:year" element={<PillarPage />} />
          <Route path="/:series" element={<PillarPage />} />
          <Route path="/:category/:slug" element={<ArticlePage />} />
          <Route path="*" element={<NotFound />} />
        </Route>

        {/* Admin login & signup (no layout) */}
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin/signup" element={<InviteSignup />} />
        <Route path="/admin/forgot" element={<ForgotPassword />} />
        <Route path="/admin/reset" element={<ResetPassword />} />

        {/* Admin pages (protected) */}
        <Route
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/admin" element={<Dashboard />} />
          <Route path="/admin/new" element={<ArticleEditor />} />
          <Route path="/admin/edit/:id" element={<ArticleEditor />} />
          <Route path="/admin/settings" element={<AdminSettings />} />
          <Route path="/admin/media" element={<MediaLibraryPage />} />
          <Route path="/admin/image-tools" element={<MediaLibraryPage />} />
          <Route path="/admin/authors" element={<AuthorManager />} />
          <Route path="/admin/meet-the-team" element={<MeetTheTeamPage />} />
          <Route path="/admin/applications" element={<ApplicationsPage />} />
          <Route path="/admin/team" element={<TeamManager />} />
          <Route path="/admin/seo" element={<SEODashboard />} />
          <Route path="/admin/sitemap" element={<SitemapPage />} />
          <Route path="/admin/stats" element={<StatsPage />} />
          <Route path="/admin/ads" element={<AdsPage />} />
          <Route path="/admin/newsletter" element={<NewsletterList />} />
          <Route path="/admin/newsletter/new" element={<NewsletterEditor />} />
          <Route path="/admin/newsletter/edit/:id" element={<NewsletterEditor />} />
          <Route path="/admin/import" element={<ImportPage />} />
          <Route path="/admin/quizzes" element={<QuizList />} />
          <Route path="/admin/polls" element={<PollList />} />
          <Route path="/admin/games" element={<GamesAdmin />} />
          <Route path="/admin/quiz/new" element={<QuizEditor />} />
          <Route path="/admin/quiz/edit/:id" element={<QuizEditor />} />
          <Route path="/admin/poll/new" element={<PollEditor />} />
          <Route path="/admin/poll/edit/:id" element={<PollEditor />} />
        </Route>
      </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
