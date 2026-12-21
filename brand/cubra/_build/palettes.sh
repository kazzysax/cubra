set -e
cd /home/user/veilcast/brand/cubra/_build
O=../options
node render.cjs "night=070708&tone=17171A&rimc=FFF8EE&keyc=F0F0F0&sky=70707A&linec=F6B414&line=0.14" $O/field-a-totality.png 1440 810 1
node render.cjs "night=0A0806&tone=1A1510&rimc=FFDDA0&keyc=F1E4CC&sky=8A6F45&linec=E9A920&line=0.22" $O/field-b-brass.png 1440 810 1
node render.cjs "night=04060C&tone=101A30&rimc=CFE3FF&keyc=E3ECFF&sky=4A6FB5&linec=8EC5FF&line=0.28" $O/field-c-midnight.png 1440 810 1
node render.cjs "night=08071A&tone=16133A&rimc=CFC6FF&keyc=E6E2FF&sky=8C7CFF&linec=8C7CFF&line=0.32" $O/field-d-umbra.png 1440 810 1
echo ALL-DONE
