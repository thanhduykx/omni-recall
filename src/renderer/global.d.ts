// Copyright (c) Thanh Duy-Steve Author (@thanhduykx) - original contributions. https://github.com/thanhduykx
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
