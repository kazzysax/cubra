set -e
cd /home/user/veilcast/brand/v3/_build
O=../field
time node render.cjs "" $O/field-hero-1600x900@2x.png 1600 900 2
node render.cjs "camy=3.2&lookz=-12" $O/field-x-header-1500x500@2x.png 1500 500 2
node render.cjs "" $O/field-cover-1200x630@2x.png 1200 630 2
node render.cjs "camy=5.2&camz=8&lookz=-6" $O/field-square-1200x1200@2x.png 1200 1200 2
echo STILLS-DONE
mkdir -p /tmp/claude-0/s/556724460679/scratchpad/loop
time node frames.cjs "" /tmp/claude-0/s/556724460679/scratchpad/loop 1280 720 180
echo FRAMES-DONE
