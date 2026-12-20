import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'OmniShield',
    short_name: 'OmniShield',
    description:
      'Privacy-first browser protection with network and page-level filtering from OmniTrust Africa.',
    version: '0.6.0',
    permissions: [
      'storage',
      'tabs',
      'alarms',
      'declarativeNetRequest',
      'declarativeNetRequestFeedback',
    ],
    // Richer declarativeNetRequest redirects (safe tracking-parameter removal)
    // need host access for the request URL. Content scripts already match these
    // origins and the extension still uses no host permission for reading pages.
    host_permissions: ['http://*/*', 'https://*/*'],
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    declarative_net_request: {
      rule_resources: [
        { id: 'advertising', enabled: true, path: 'dnr/advertising.json' },
        { id: 'tracking', enabled: true, path: 'dnr/tracking.json' },
        { id: 'analytics', enabled: true, path: 'dnr/analytics.json' },
        { id: 'malvertising', enabled: true, path: 'dnr/malvertising.json' },
        { id: 'annoyances', enabled: true, path: 'dnr/annoyances.json' },
        { id: 'social', enabled: true, path: 'dnr/social.json' },
      ],
    },
    web_accessible_resources: [
      {
        resources: ['redirect/*'],
        matches: ['<all_urls>'],
      },
    ],
    action: {
      default_title: 'OmniShield',
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'omnishield@omnitrust.africa',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
  vite: () => ({
    plugins: [tailwindcss()],
    define: {
      __OMNISHIELD_BUILD_TARGET__: JSON.stringify(process.env.OMNISHIELD_TARGET ?? ''),
    },
  }),
});
