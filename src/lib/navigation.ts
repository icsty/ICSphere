export const studentPages = [
  { path: '/dashboard', label: 'Dashboard' },
  { path: '/schedule', label: 'My schedule' },
  { path: '/announcements', label: 'Announcements' },
  { path: '/enrollment', label: 'Enrollment information' },
  { path: '/resources', label: 'Academic resources' },
  { path: '/profile', label: 'My profile' },
] as const

export const adminPages = [
  { path: '/admin', label: 'Dashboard' },
  { path: '/admin/registrations', label: 'Registration review' },
  { path: '/admin/announcements', label: 'Manage announcements' },
  { path: '/admin/resources', label: 'Manage resources' },
  { path: '/admin/enrollment', label: 'Manage enrollment' },
] as const

export function readRoute(pathname: string) {
  return pathname.replace(/\/+$/, '') || '/'
}

export function navigate(path: string, replace = false) {
  if (replace) window.history.replaceState(window.history.state, '', path)
  else window.history.pushState(null, '', path)

  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function resolveScreen(
  route: string,
  development: boolean,
  signedIn: boolean,
  approved = false,
  administrator = false,
) {
  const preview = development && route.startsWith('/preview/')
  const path = preview ? route.slice('/preview'.length) : route

  const adminRoute = adminPages.some(page => page.path === path)
  const known = [
    '/login',
    '/onboarding',
    '/verification',
    ...studentPages.map(page => page.path),
    ...adminPages.map(page => page.path),
  ].includes(path)

  if (!known) {
    return { path, preview: false, access: 'missing' as const }
  }

  if (preview) {
    if (adminRoute || path === '/login') return { path, preview: false, access: 'missing' as const }
    return { path, preview, access: 'screen' as const }
  }

  if (path === '/login') {
    return { path, preview: false, access: 'screen' as const }
  }

  if (!signedIn) {
    return { path, preview: false, access: 'signin' as const }
  }

  if (path === '/onboarding' || path === '/verification') {
    return { path, preview: false, access: 'screen' as const }
  }

  if (adminRoute) {
    if (administrator) {
      return { path, preview: false, access: 'screen' as const }
    }

    return { path, preview: false, access: 'restricted' as const }
  }

  if (approved) {
    return { path, preview: false, access: 'screen' as const }
  }

  return { path, preview: false, access: 'restricted' as const }
}
