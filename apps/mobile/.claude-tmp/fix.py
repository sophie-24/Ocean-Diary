import sys,os
root=sys.argv[1]
def edit(p, pairs):
    p=os.path.join(root,p); s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(p,a[:60]); s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
ANY="  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RN's list ref types don't match useScrollToTop's\n"
edit('src/features/discover/DiscoverSelectScreen.tsx',[("  const scrollRef = useRef<ScrollView>(null);",ANY+"  const scrollRef = useRef<any>(null);")])
edit('src/features/log/LogListScreen.tsx',[("  const listRef = useRef<SectionList<DiveLog>>(null);",ANY+"  const listRef = useRef<any>(null);"),
  ("  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor","  scrim: { position: \"absolute\", top: 0, right: 0, bottom: 0, left: 0, backgroundColor")])
edit('src/features/dogam/SiteMapScreen.tsx',[("  const listRef = useRef<FlatList<SiteEntry>>(null);",ANY+"  const listRef = useRef<any>(null);")])
edit('src/features/home/HomeSheet.tsx',[("  const scrollRef = useRef<ScrollView>(null);","  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);")])
edit('src/features/log/LogListScreen.tsx',[("""            </View>
          ) : null
        }""","""            </View>
          ) : undefined
        }""")])
edit('src/features/home/HomeSheet.tsx',[("import { useEffect, useMemo, useRef, useState, type ReactNode } from \"react\";","import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from \"react\";"),("useRef<React.ComponentRef<typeof ScrollView>>","useRef<ComponentRef<typeof ScrollView>>")])
