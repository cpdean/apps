# apps

snapshots of my single page apps, served by github pages at https://conradpdean.com/apps/

each folder is a copy, so don't edit it here. change the app in its own repo, then run `deploy-app` there.

`index.html` is the list of apps. every deploy rebuilds it, so don't edit that either. `deploy-app --reindex` rebuilds it on its own.

`bin/deploy-app` is the script. to install it:

    ln -s "$PWD/bin/deploy-app" ~/.local/bin/deploy-app
