import type { DetailedHTMLProps, HTMLAttributes } from 'react';
import type { OmniIpcApi } from '../shared/types';

declare global {
  interface Window {
    omniApi: OmniIpcApi;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: DetailedHTMLProps<
        HTMLAttributes<HTMLElement> & {
          src?: string;
          partition?: string;
          allowpopups?: string | boolean;
        },
        HTMLElement
      >;
    }
  }
}

export {};
