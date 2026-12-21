set -e
cd /home/user/veilcast/brand/cubra/_build
M="night=05070D&tone=101A30&rimc=CFE3FF&keyc=E3ECFF&sky=4A6FB5&linec=8EC5FF&line=0.28"
O=../field
node render.cjs "$M" $O/field-hero-1600x900@2x.png 1600 900 2
node render.cjs "$M&camy=3.2&lookz=-12" $O/field-x-header-1500x500@2x.png 1500 500 2
node render.cjs "$M" $O/field-cover-1200x630@2x.png 1200 630 2
node render.cjs "$M&camy=5.2&camz=8&lookz=-6" $O/field-square-1200x1200@2x.png 1200 1200 2
echo STILLS-DONE
F=/tmp/claude-0/s/556724460679/scratchpad/loopc
rm -f $F/*.png
node frames.cjs "$M" $F 1280 720 180
ffmpeg -y -loglevel error -framerate 30 -i $F/f%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart ../motion/cubra-field-loop-1280x720.mp4
echo FRAMES-DONE
