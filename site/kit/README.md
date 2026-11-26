# kit

The look of this site: the Overtone Foundry app kit (P1, green phosphor), bundled into one file so the page fetches
nothing from anywhere else. Fonts: VT323 and JetBrains Mono, both under the SIL Open Font License, from @fontsource.

Rebuild from a checkout of the kit next to this repo:

    cd ../overtone-foundry-app-kit
    ../audience-plugin/node_modules/.bin/esbuild src/css/kit.css --bundle --minify \
      --loader:.woff2=file --loader:.woff=file '--asset-names=fonts/[name]-[hash]' \
      --outfile=../audience-plugin/site/kit/kit.css
