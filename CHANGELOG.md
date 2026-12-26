# Changelog

## [0.79.0](https://github.com/erclx/frameboard/compare/v0.78.0...v0.79.0) (2026-12-26)


### Features

* **landing:** play dusk clips in dark and show dusk in the film ([#651](https://github.com/erclx/frameboard/issues/651)) ([b36289d](https://github.com/erclx/frameboard/commit/b36289d33d10c2f3437a85e75317d35035206bee))

## [0.78.0](https://github.com/erclx/frameboard/compare/v0.77.0...v0.78.0) (2026-12-26)


### Features

* **cli:** read docs by topic and print JSON on one line ([#649](https://github.com/erclx/frameboard/issues/649)) ([54712f8](https://github.com/erclx/frameboard/commit/54712f89e2cf3d8e87415fefaa8ad4361b27367d))
* **landing:** rebuild the page to the day and dusk design ([#647](https://github.com/erclx/frameboard/issues/647)) ([97eaf5d](https://github.com/erclx/frameboard/commit/97eaf5d607653d87c0743bba382a6ebe7c0e8d0b))
* **present:** add a theme button and stop notes moving the board ([#644](https://github.com/erclx/frameboard/issues/644)) ([be0dcca](https://github.com/erclx/frameboard/commit/be0dcca438e5da84e91bfa15323d94250142895d))
* **sections:** select several sections and act on them together ([#646](https://github.com/erclx/frameboard/issues/646)) ([ea7fef8](https://github.com/erclx/frameboard/commit/ea7fef8aa522fffe5d29915bb2caa83ad74e07aa))


### Bug Fixes

* **board:** keep renamed pages loaded and undo the change being saved ([#643](https://github.com/erclx/frameboard/issues/643)) ([5f790d0](https://github.com/erclx/frameboard/commit/5f790d0fdc5166f69dcd4492890ebf37e4ac53a4))

## [0.77.0](https://github.com/erclx/frameboard/compare/v0.76.1...v0.77.0) (2026-12-25)


### Features

* **canvas:** keep a pinch from zooming the browser on a board ([#641](https://github.com/erclx/frameboard/issues/641)) ([bba5d1a](https://github.com/erclx/frameboard/commit/bba5d1ab8b9e8d896cf09b94f0dbed17421c8cc6))
* **cli:** generate an image from a reference picture ([#639](https://github.com/erclx/frameboard/issues/639)) ([fbb9a58](https://github.com/erclx/frameboard/commit/fbb9a5859c19aba2b872d57ad10aa3bb9b82c13a))
* **sections:** add a section menu and copy a section as one image ([#638](https://github.com/erclx/frameboard/issues/638)) ([c01a234](https://github.com/erclx/frameboard/commit/c01a234367c0cf5c39519c83b7942d10c5048fe5))
* **sections:** keep every section's name above its edge ([#642](https://github.com/erclx/frameboard/issues/642)) ([a774b43](https://github.com/erclx/frameboard/commit/a774b4304254e577e0d6fb4e02d34f479d4997f8))

## [0.76.1](https://github.com/erclx/frameboard/compare/v0.76.0...v0.76.1) (2026-12-20)


### Bug Fixes

* **canvas:** keep the outline on a fast reorder drag ([#635](https://github.com/erclx/frameboard/issues/635)) ([60805e9](https://github.com/erclx/frameboard/commit/60805e9043cbe171a96c9177643e28c8dff6afe3))
* **home:** keep hovered rows readable and the header still ([#632](https://github.com/erclx/frameboard/issues/632)) ([95ef56d](https://github.com/erclx/frameboard/commit/95ef56d20af699461b55bae7f439eb229d5fbf45))
* **inspector:** say what a click selects in the empty hint ([#634](https://github.com/erclx/frameboard/issues/634)) ([5b84af1](https://github.com/erclx/frameboard/commit/5b84af174b0fc43d577016ebdd31c5767435a4bd))

## [0.76.0](https://github.com/erclx/frameboard/compare/v0.75.0...v0.76.0) (2026-12-20)


### Features

* **checks:** report a frame the browser could not check ([#626](https://github.com/erclx/frameboard/issues/626)) ([c7a4e62](https://github.com/erclx/frameboard/commit/c7a4e62bb8b001966a8ce8f1c9d183a0576fd7c3))


### Bug Fixes

* **canvas:** hold outline and place through edits, drop emptied text ([#629](https://github.com/erclx/frameboard/issues/629)) ([59a9dc1](https://github.com/erclx/frameboard/commit/59a9dc18dc48546609cce449b4a2337f9bda7192))
* **canvas:** keep a frame drawn while an edit reloads it ([#627](https://github.com/erclx/frameboard/issues/627)) ([624073f](https://github.com/erclx/frameboard/commit/624073f3142b4353f8e4546bf4707e4e49d3a748))
* **server:** list and save past a file Windows holds ([#630](https://github.com/erclx/frameboard/issues/630)) ([feeb5a0](https://github.com/erclx/frameboard/commit/feeb5a03c6b1ef8ed9b8a98d63d9034bb8bed62c))

## [0.75.0](https://github.com/erclx/frameboard/compare/v0.74.0...v0.75.0) (2026-12-16)


### Features

* **canvas:** hint, size, and style a new text before its first letter ([#623](https://github.com/erclx/frameboard/issues/623)) ([146051b](https://github.com/erclx/frameboard/commit/146051b6cbdf0c1ab0959dbadbfbd9347583c7ef))
* **canvas:** take a new text out with one undo after typing ([#624](https://github.com/erclx/frameboard/issues/624)) ([8571e6d](https://github.com/erclx/frameboard/commit/8571e6d7befeebc0e526b122536054f709d3d782))


### Bug Fixes

* **canvas:** keep copies, aligned shapes, and unwrapped parts in place ([#621](https://github.com/erclx/frameboard/issues/621)) ([cc73bd8](https://github.com/erclx/frameboard/commit/cc73bd84ad19c1b90cfbcf01a1b02d2c4f602757))
* **capture:** replace a broken capture browser without a restart ([#625](https://github.com/erclx/frameboard/issues/625)) ([486241d](https://github.com/erclx/frameboard/commit/486241d95cc6db51e30567743f43153656036cb6))

## [0.74.0](https://github.com/erclx/frameboard/compare/v0.73.0...v0.74.0) (2026-12-16)


### Features

* **canvas:** carry shapes freely and keep the outline on them ([#618](https://github.com/erclx/frameboard/issues/618)) ([5b5e751](https://github.com/erclx/frameboard/commit/5b5e751db1e2a0f87ac268ef9368f918f751c1c8))
* **canvas:** land every press on what is under it ([#616](https://github.com/erclx/frameboard/issues/616)) ([409ac64](https://github.com/erclx/frameboard/commit/409ac64edeba8cfef1b5d979a4ba0a34d94df47d))
* **desktop:** add a full help menu and a settings sheet ([#617](https://github.com/erclx/frameboard/issues/617)) ([b3862b9](https://github.com/erclx/frameboard/commit/b3862b917efb23cac3a829cb80e5eba30294dab1))
* **desktop:** add installer names that never carry a version ([#619](https://github.com/erclx/frameboard/issues/619)) ([d5dc910](https://github.com/erclx/frameboard/commit/d5dc910b53c245923519cf511cb7193e7d49ac1d))
* **home:** add board names, the open board's menu, and empty folders ([#614](https://github.com/erclx/frameboard/issues/614)) ([9f1515f](https://github.com/erclx/frameboard/commit/9f1515f318580c8ae6d035af0f08a34cda88699d))

## [0.73.0](https://github.com/erclx/frameboard/compare/v0.72.0...v0.73.0) (2026-12-13)


### Features

* **home:** keep the rail in place and carry viewer choices on a switch ([#609](https://github.com/erclx/frameboard/issues/609)) ([2da7ad0](https://github.com/erclx/frameboard/commit/2da7ad02c84a086d6a145c100cc17c3dab8c9dd7))
* **home:** paint the home shell in a board switch's first frame ([#612](https://github.com/erclx/frameboard/issues/612)) ([c4b562f](https://github.com/erclx/frameboard/commit/c4b562f4905c0c1c8b4c2f8ccdef7783994da5e5))

## [0.72.0](https://github.com/erclx/frameboard/compare/v0.71.0...v0.72.0) (2026-12-13)


### Features

* **desktop:** auto-update windows and appimage builds ([#602](https://github.com/erclx/frameboard/issues/602)) ([3066f61](https://github.com/erclx/frameboard/commit/3066f617475c3b92147211280d303c241ff4076d))
* **home:** list only real boards on the rail and act on them ([#605](https://github.com/erclx/frameboard/issues/605)) ([d78526a](https://github.com/erclx/frameboard/commit/d78526a2b15ebaeb4657c8e395b5e2f4a75184da))
* **home:** pick one project at a time from a hover checkbox ([#607](https://github.com/erclx/frameboard/issues/607)) ([732918c](https://github.com/erclx/frameboard/commit/732918c649c6f8be370499a6acde6b6f11d22975))
* **home:** select folders beside projects and delete a folder whole ([#608](https://github.com/erclx/frameboard/issues/608)) ([c3f01a1](https://github.com/erclx/frameboard/commit/c3f01a1b80c6109e6c7eb78e0a3fc4a74bbae764))
* **home:** select several projects and act on them together ([#606](https://github.com/erclx/frameboard/issues/606)) ([a42f39d](https://github.com/erclx/frameboard/commit/a42f39d7c952c2fbb4aaaf0751f256ea7c9fe6c2))

## [0.71.0](https://github.com/erclx/frameboard/compare/v0.70.0...v0.71.0) (2026-12-12)


### Features

* **canvas:** flip, hug, and turn from handles, and fit a frame's width ([#597](https://github.com/erclx/frameboard/issues/597)) ([37acc2f](https://github.com/erclx/frameboard/commit/37acc2f77642d2f75a5154dfd205461af435cfef))
* **canvas:** keep Hug on Absolute, dot hovered children, show Alt gaps ([#595](https://github.com/erclx/frameboard/issues/595)) ([f9b032b](https://github.com/erclx/frameboard/commit/f9b032b4c6760d4ae238f49059c94245443f401c))
* **canvas:** land a pasted or duplicated frame clear of its page ([#601](https://github.com/erclx/frameboard/issues/601)) ([2c104b7](https://github.com/erclx/frameboard/commit/2c104b75e78407d0f70d3f2ccc293b581d04f875))


### Bug Fixes

* **capture:** fit free children and hold text in both layouts ([#600](https://github.com/erclx/frameboard/issues/600)) ([dc06ebe](https://github.com/erclx/frameboard/commit/dc06ebe96db69a279cb4fd48023b429faf4f7ba5))

## [0.70.0](https://github.com/erclx/frameboard/compare/v0.69.0...v0.70.0) (2026-12-12)


### Features

* **canvas:** drag shapes into another frame and preview copies live ([#591](https://github.com/erclx/frameboard/issues/591)) ([6641196](https://github.com/erclx/frameboard/commit/66411961ddd2821759ec2beb588c4c2ba213dd9c))
* **canvas:** duplicate, copy, cut, and paste a selected element ([#596](https://github.com/erclx/frameboard/issues/596)) ([8762349](https://github.com/erclx/frameboard/commit/87623497ffc0197ad03868e77ecc1432366603f7))
* **canvas:** remove a container on Ctrl+Backspace too ([#598](https://github.com/erclx/frameboard/issues/598)) ([7302ece](https://github.com/erclx/frameboard/commit/7302ece775165d79ba63befab375b7154e900d96))


### Bug Fixes

* **canvas:** toast when an arrange press moves no shape ([#593](https://github.com/erclx/frameboard/issues/593)) ([05c3b39](https://github.com/erclx/frameboard/commit/05c3b39e14730b81f15e37e0175e6026b73f39ac))

## [0.69.0](https://github.com/erclx/frameboard/compare/v0.68.0...v0.69.0) (2026-12-11)


### Features

* **canvas:** pick a frame's child on a click and outline it on hover ([#590](https://github.com/erclx/frameboard/issues/590)) ([26561d3](https://github.com/erclx/frameboard/commit/26561d3199fb203049ff7c1fd454545807416a92))
* **layers:** outline the element a Layers row points at ([#588](https://github.com/erclx/frameboard/issues/588)) ([86fecba](https://github.com/erclx/frameboard/commit/86fecba7555725bf3cd8eea48c1628d931abc2f0))

## [0.68.0](https://github.com/erclx/frameboard/compare/v0.67.0...v0.68.0) (2026-12-11)


### Features

* **canvas:** step a double-click one level down and fix a Layers drop ([#585](https://github.com/erclx/frameboard/issues/585)) ([9a16710](https://github.com/erclx/frameboard/commit/9a16710042f8a1e76fc51bc93bc30e1002367479))


### Bug Fixes

* **inspector:** fit four-digit sizes and hold the crumb name when narrow ([#582](https://github.com/erclx/frameboard/issues/582)) ([152a9d5](https://github.com/erclx/frameboard/commit/152a9d54d83f037bd2a34f43fb3083cac5fb9971))
* **server:** accept a new board's token before writing its address ([#584](https://github.com/erclx/frameboard/issues/584)) ([00c6956](https://github.com/erclx/frameboard/commit/00c6956dc0f08f02d328c80e901d2bacfb9eef06))

## [0.67.0](https://github.com/erclx/frameboard/compare/v0.66.0...v0.67.0) (2026-12-11)


### Features

* **canvas:** add Remove container, Alt copies, and Ctrl deep select ([#580](https://github.com/erclx/frameboard/issues/580)) ([ac79826](https://github.com/erclx/frameboard/commit/ac798263c12bc33352ab7ab8dce99305c493dbcb))
* **inspector:** lay out the inspector the way Figma does ([#579](https://github.com/erclx/frameboard/issues/579)) ([1c01d14](https://github.com/erclx/frameboard/commit/1c01d14de43857db78f03e14d67b35d132b96491))


### Bug Fixes

* **canvas:** outline a pick its busy frame answers past the reply wait ([#576](https://github.com/erclx/frameboard/issues/576)) ([f55d686](https://github.com/erclx/frameboard/commit/f55d686f7f2ee1fcd653d43c8a99b2f097243457))
* **home:** rove folder keys, drop scratch boards, and hold the shell ([#581](https://github.com/erclx/frameboard/issues/581)) ([171cfa0](https://github.com/erclx/frameboard/commit/171cfa0c9e17f08f5ef9df5280fd92748092edc7))

## [0.66.0](https://github.com/erclx/frameboard/compare/v0.65.0...v0.66.0) (2026-12-10)


### Features

* **desktop:** drive the packaged app end to end on each runner ([#572](https://github.com/erclx/frameboard/issues/572)) ([d189bad](https://github.com/erclx/frameboard/commit/d189badfad17a1f59d855ae885da61f05e9637df))
* **desktop:** hold the start card still and draw the app icon ([#570](https://github.com/erclx/frameboard/issues/570)) ([6474748](https://github.com/erclx/frameboard/commit/6474748cae8baff0e4c8b3750e51d3493951bf30))
* **rail:** open the app's picker and land switches on home ([#571](https://github.com/erclx/frameboard/issues/571)) ([5a0b9dc](https://github.com/erclx/frameboard/commit/5a0b9dc3917ebd29952ea52cf5f57e90321634cc))

## [0.65.0](https://github.com/erclx/frameboard/compare/v0.64.0...v0.65.0) (2026-12-10)


### Features

* **capture:** measure evidence drift on a ci runner by dispatch ([#566](https://github.com/erclx/frameboard/issues/566)) ([ddbef7e](https://github.com/erclx/frameboard/commit/ddbef7e254f2bb48333b3bc0b734ab03b2396470))
* **capture:** render evidence baselines on the ci runner ([#569](https://github.com/erclx/frameboard/issues/569)) ([662db5d](https://github.com/erclx/frameboard/commit/662db5da938215f4be28ea0fa6faef608c65211a))


### Bug Fixes

* **components:** keep a copy's drawn size while its text is open ([#567](https://github.com/erclx/frameboard/issues/567)) ([d0e32e9](https://github.com/erclx/frameboard/commit/d0e32e9ef46bc58425a99e174b9fc3324c7e67b1))

## [0.64.0](https://github.com/erclx/frameboard/compare/v0.63.0...v0.64.0) (2026-12-10)


### Features

* **board:** rest centered dialogs at the optical center ([#565](https://github.com/erclx/frameboard/issues/565)) ([bcc818e](https://github.com/erclx/frameboard/commit/bcc818e795d2c76c153fa9233d021b1a7f49218d))
* **cli:** report a running but slow server as not answering in check ([#563](https://github.com/erclx/frameboard/issues/563)) ([b290fc5](https://github.com/erclx/frameboard/commit/b290fc5356f9e15ecbe83d0c5a2841ab82aa7a00))
* **components:** restyle one copy's parts by hand in Properties ([#556](https://github.com/erclx/frameboard/issues/556)) ([34cd151](https://github.com/erclx/frameboard/commit/34cd151f62e9c6a534e1aba5d78358a28adcb9d5))


### Bug Fixes

* **board:** follow an undo in a copy's variant control ([#562](https://github.com/erclx/frameboard/issues/562)) ([8a84ae3](https://github.com/erclx/frameboard/commit/8a84ae3618589bb8be9655296146cd98512ecf4d))
* **canvas:** fit live reservations when a page opens ([#560](https://github.com/erclx/frameboard/issues/560)) ([d1cf964](https://github.com/erclx/frameboard/commit/d1cf964ea3c543998bf427ab16ab58a944d6c84d))
* **inspector:** add a grey fill in a project with no color tokens ([#561](https://github.com/erclx/frameboard/issues/561)) ([7f48824](https://github.com/erclx/frameboard/commit/7f4882470c32e791aeeffa8fa8b79363f80d09a4))

## [0.63.0](https://github.com/erclx/frameboard/compare/v0.62.0...v0.63.0) (2026-12-10)


### Features

* **board:** drop the middle dots that join values in labels ([#554](https://github.com/erclx/frameboard/issues/554)) ([bc75d9e](https://github.com/erclx/frameboard/commit/bc75d9ebc834ef7055b8cacbd38a1044a3a16bec))
* **desktop:** ship an unsigned Windows installer ([#557](https://github.com/erclx/frameboard/issues/557)) ([6637da5](https://github.com/erclx/frameboard/commit/6637da5cee4ac74c2df751abcba78fc882ad0cbd))


### Bug Fixes

* **desktop:** sign the macOS app ad hoc so releases carry it ([#559](https://github.com/erclx/frameboard/issues/559)) ([dd445f2](https://github.com/erclx/frameboard/commit/dd445f28c21093082c882cfd56c9e7acf389d740))
* **records:** retry a rename over a held target on windows ([#558](https://github.com/erclx/frameboard/issues/558)) ([589b3e3](https://github.com/erclx/frameboard/commit/589b3e3de154eb50f209d4c56edb593b26e21475))

## [0.62.0](https://github.com/erclx/frameboard/compare/v0.61.0...v0.62.0) (2026-12-09)


### Features

* **components:** make, place, and edit components by hand on the board ([#546](https://github.com/erclx/frameboard/issues/546)) ([b87e952](https://github.com/erclx/frameboard/commit/b87e952a9ef0a4e96af504299b24986a1776b289))
* **inspector:** give help and swatch buttons a 24px target ([#553](https://github.com/erclx/frameboard/issues/553)) ([6bd9f0b](https://github.com/erclx/frameboard/commit/6bd9f0b7b5daafdf431ed14137f9e1ebd2a942b6))
* **inspector:** toggle a kit's modifier classes with chips ([#550](https://github.com/erclx/frameboard/issues/550)) ([b6f418b](https://github.com/erclx/frameboard/commit/b6f418b9b6429a95f70412d6b8b867ec82a61649))


### Bug Fixes

* **changes:** withdraw marks on frames the board was still writing ([#551](https://github.com/erclx/frameboard/issues/551)) ([b1f0d82](https://github.com/erclx/frameboard/commit/b1f0d826cbffa06143cfd011973cfd0d3ba8c4d8))

## [0.61.0](https://github.com/erclx/frameboard/compare/v0.60.0...v0.61.0) (2026-12-09)


### Features

* **board:** open one panel at a time in a narrow window ([#547](https://github.com/erclx/frameboard/issues/547)) ([05823af](https://github.com/erclx/frameboard/commit/05823af2cc11d4f196d53afd05dbea89e72b716e))
* **desktop:** ship an unsigned Electron app for macOS and Linux ([#542](https://github.com/erclx/frameboard/issues/542)) ([7d676d0](https://github.com/erclx/frameboard/commit/7d676d0ff0fa154a20b6e8cd4a7e2e0b1f3d0794))
* **home:** fit the folder dialog, group Switch project, fix Find ([#544](https://github.com/erclx/frameboard/issues/544)) ([c31cbea](https://github.com/erclx/frameboard/commit/c31cbeac6cb169d544c91dd73162629c073f034c))


### Bug Fixes

* **left-panel:** tell hover from current and show a filter's match ([#541](https://github.com/erclx/frameboard/issues/541)) ([4821532](https://github.com/erclx/frameboard/commit/4821532a10c46dc97de6f61d68e2b664a5cb537b))
* **windows:** unskip the Windows cases and check platforms on each PR ([#543](https://github.com/erclx/frameboard/issues/543)) ([d8e377c](https://github.com/erclx/frameboard/commit/d8e377c19c90290b8359b9badd3b027949ab22ca))

## [0.60.0](https://github.com/erclx/frameboard/compare/v0.59.0...v0.60.0) (2026-12-09)


### Features

* **components:** draw component files in frames and add agent verbs ([#537](https://github.com/erclx/frameboard/issues/537)) ([b7f2006](https://github.com/erclx/frameboard/commit/b7f2006abde9f158f89697ff3dc01658eb9f3fb9))
* **publish:** publish a home folder's projects with --group ([#539](https://github.com/erclx/frameboard/issues/539)) ([9234427](https://github.com/erclx/frameboard/commit/9234427e89d97ab7a90705286c4f46c08ef9184b))

## [0.59.0](https://github.com/erclx/frameboard/compare/v0.58.0...v0.59.0) (2026-12-09)


### Features

* **home:** add a board rail that opens, starts, and adds boards ([#530](https://github.com/erclx/frameboard/issues/530)) ([ab92cd1](https://github.com/erclx/frameboard/commit/ab92cd1c62841d7e315ee0e6fe033b4e04d46ce0))
* **inspector:** collapse empty styles and tidy each inspector state ([#535](https://github.com/erclx/frameboard/issues/535)) ([d7e6538](https://github.com/erclx/frameboard/commit/d7e6538838b7e21920ca8457bc05c809acc76251))
* **inspector:** settle and refuse step numbers, fit overview slides ([#532](https://github.com/erclx/frameboard/issues/532)) ([9760e5b](https://github.com/erclx/frameboard/commit/9760e5bc171efca927eb3a32286b874cd79cc253))
* **sections:** keep toned ribbons clear of frame labels at any zoom ([#536](https://github.com/erclx/frameboard/issues/536)) ([603ce32](https://github.com/erclx/frameboard/commit/603ce3211e1285ff14b230c6eec8b80aa7361a98))
* **windows:** run Frameboard on native Windows ([#533](https://github.com/erclx/frameboard/issues/533)) ([a6dbf14](https://github.com/erclx/frameboard/commit/a6dbf14cca5c3cb6df2d750f410ba68be89f1114))


### Bug Fixes

* **checks:** stop flagging class-themed and fixed-height frames ([#529](https://github.com/erclx/frameboard/issues/529)) ([8044b34](https://github.com/erclx/frameboard/commit/8044b34595bcaa23a7a7806f4a0559bbe417b154))
* **editing:** stop hand edits breaking layout, stacking, and keys ([#534](https://github.com/erclx/frameboard/issues/534)) ([4e49058](https://github.com/erclx/frameboard/commit/4e490586bf2c72f1f049e340467e02648ba69207))

## [0.58.0](https://github.com/erclx/frameboard/compare/v0.57.0...v0.58.0) (2026-11-30)


### Features

* **home:** add New folder and place dialogs by how they size ([#522](https://github.com/erclx/frameboard/issues/522)) ([0a389c4](https://github.com/erclx/frameboard/commit/0a389c42092fb3d29885dfa58f2f2069d172749c))
* **publish:** write a board as a static view-only copy ([#523](https://github.com/erclx/frameboard/issues/523)) ([4474397](https://github.com/erclx/frameboard/commit/447439723cb8a66d3889fbef2e54fd7292cc7f2f))

## [0.57.0](https://github.com/erclx/frameboard/compare/v0.56.1...v0.57.0) (2026-11-30)


### Features

* **board:** ring device bodies, show frame step arrows, filter layers ([#518](https://github.com/erclx/frameboard/issues/518)) ([68dc228](https://github.com/erclx/frameboard/commit/68dc22878c2fe50c9a013dfde98f5834e3e86f2a))
* **checks:** add an opt-in middle-dot warning for joined text runs ([#521](https://github.com/erclx/frameboard/issues/521)) ([8a596b3](https://github.com/erclx/frameboard/commit/8a596b380c2fd026324f1f4fd0de53d604b3f818))
* **sections:** add a section verb and a tone drawn as a ribbon ([#520](https://github.com/erclx/frameboard/issues/520)) ([2b2e3d4](https://github.com/erclx/frameboard/commit/2b2e3d4f907aba5f9f0f72a5b412df6a9f253557))
* **servers:** list, open, and stop every running board ([#519](https://github.com/erclx/frameboard/issues/519)) ([ebe74b7](https://github.com/erclx/frameboard/commit/ebe74b7d85b789653498faf0a7679b5d72edebec))


### Bug Fixes

* **capture:** accept a font's weight-named faces as the family ([#516](https://github.com/erclx/frameboard/issues/516)) ([f9b393d](https://github.com/erclx/frameboard/commit/f9b393d358662083d67c431bb57e666076029c29))

## [0.56.1](https://github.com/erclx/frameboard/compare/v0.56.0...v0.56.1) (2026-11-25)


### Bug Fixes

* **theme:** close the picker alone on Esc and toast a late refusal ([#510](https://github.com/erclx/frameboard/issues/510)) ([0832845](https://github.com/erclx/frameboard/commit/0832845cf2541e8e27ac41ca41350918298d05b6))

## [0.56.0](https://github.com/erclx/frameboard/compare/v0.55.0...v0.56.0) (2026-11-25)


### Features

* **canvas:** step frames on cmd or ctrl shift arrows ([#506](https://github.com/erclx/frameboard/issues/506)) ([bb123cb](https://github.com/erclx/frameboard/commit/bb123cbccadc1a289853b073feb4ce1a142c79b1))


### Bug Fixes

* **assets:** keep focus in the Delete confirm and return it to the tile ([#504](https://github.com/erclx/frameboard/issues/504)) ([48a3d6a](https://github.com/erclx/frameboard/commit/48a3d6a2b172454fe27b0c4553ac7b118e9ed1a3))
* **capture:** shoot an element to its painted edges ([#508](https://github.com/erclx/frameboard/issues/508)) ([acedcbe](https://github.com/erclx/frameboard/commit/acedcbe6dfb793a4a7ef0cb6b4420ecea6907d1b))
* **follow:** skip a change older than the newest claim ([#503](https://github.com/erclx/frameboard/issues/503)) ([40e107d](https://github.com/erclx/frameboard/commit/40e107dceb1d9811695ada7a607eebf8171bcea3))
* **toast:** keep a toast's content clear of its close button ([#509](https://github.com/erclx/frameboard/issues/509)) ([895c82e](https://github.com/erclx/frameboard/commit/895c82ea15019e7a0ae4ee3c782fb8a3e5926f22))

## [0.55.0](https://github.com/erclx/frameboard/compare/v0.54.0...v0.55.0) (2026-11-25)


### Features

* **assets:** open find and generate in a wide dialog with a preview ([#497](https://github.com/erclx/frameboard/issues/497)) ([79a254f](https://github.com/erclx/frameboard/commit/79a254f8a60a2c7ce9011db43213cdc93ab842c7))
* **canvas:** walk the frame stepper in canvas order ([#500](https://github.com/erclx/frameboard/issues/500)) ([4c25713](https://github.com/erclx/frameboard/commit/4c257137090b5bb53436563c21dacdb2894f53f7))
* **model:** move, turn, and size a 3D model along each axis ([#499](https://github.com/erclx/frameboard/issues/499)) ([47c39b8](https://github.com/erclx/frameboard/commit/47c39b826ef23ad9982a3bd91954f30f38546e66))
* **present:** tune a slide's steps by hand ([#502](https://github.com/erclx/frameboard/issues/502)) ([948a455](https://github.com/erclx/frameboard/commit/948a4552ee96185829e1bdf7084c4dabcf2d5971))
* **theme:** open the theme in a wide dialog from summary cards ([#501](https://github.com/erclx/frameboard/issues/501)) ([b0930c2](https://github.com/erclx/frameboard/commit/b0930c2b445f90d1a8747dd8fe004bd1d53aa66c))

## [0.54.0](https://github.com/erclx/frameboard/compare/v0.53.0...v0.54.0) (2026-11-25)


### Features

* **inspector:** scroll each side panel's tab under its header ([#494](https://github.com/erclx/frameboard/issues/494)) ([d68c6b2](https://github.com/erclx/frameboard/commit/d68c6b2772e5e6a338b9296bb4d63576d9f7e84f))
* **layers:** draw the music glyph on an audio element's row ([#492](https://github.com/erclx/frameboard/issues/492)) ([dfd9976](https://github.com/erclx/frameboard/commit/dfd997603e74d512282daf2610e133c4b0e83b75))
* **live:** follow a project renamed outside the board ([#496](https://github.com/erclx/frameboard/issues/496)) ([660c770](https://github.com/erclx/frameboard/commit/660c770daf1874a4d2e18f21cb609d5c7f6a661d))
* **ui:** draw a focused button's ring at 3 to 1 or more ([#493](https://github.com/erclx/frameboard/issues/493)) ([f1976ec](https://github.com/erclx/frameboard/commit/f1976ec5799b06c19412261ca75cbe5f4e0ac503))


### Bug Fixes

* **follow:** hold still while a page presents ([#491](https://github.com/erclx/frameboard/issues/491)) ([6379974](https://github.com/erclx/frameboard/commit/6379974e77780cdb8814464ff09eeabe4f17374f))

## [0.53.0](https://github.com/erclx/frameboard/compare/v0.52.0...v0.53.0) (2026-11-25)


### Features

* **canvas:** paint an element past a frame's left or top edge ([#487](https://github.com/erclx/frameboard/issues/487)) ([9d27103](https://github.com/erclx/frameboard/commit/9d27103342c6556b66f8309939ae5d7341ef65c2))
* **claims:** release several frames and reserve at a named size ([#490](https://github.com/erclx/frameboard/issues/490)) ([07c4ccd](https://github.com/erclx/frameboard/commit/07c4ccd41183837d6590593424d79768ff74c594))
* **kits:** update a held kit in one call with kit add --replace ([#489](https://github.com/erclx/frameboard/issues/489)) ([5797956](https://github.com/erclx/frameboard/commit/57979567eb03ec48803da7ec8e99fe61b470f42f))


### Bug Fixes

* **device:** fit a shown phone to its page and status bar on the board ([#485](https://github.com/erclx/frameboard/issues/485)) ([926c3d8](https://github.com/erclx/frameboard/commit/926c3d8202ce3ec3dd9f2b05ec71e06a48745978))


### Performance Improvements

* **live:** send a tab a patch per write batch ([#488](https://github.com/erclx/frameboard/issues/488)) ([b7c91c9](https://github.com/erclx/frameboard/commit/b7c91c9826eab3cb5b48065b48b2ff41e437ba2b))

## [0.52.0](https://github.com/erclx/frameboard/compare/v0.51.0...v0.52.0) (2026-11-24)


### Features

* **access:** offer an edit button in a view-only tab ([#478](https://github.com/erclx/frameboard/issues/478)) ([be129e2](https://github.com/erclx/frameboard/commit/be129e2615ad3deb9b6afbdbf4d67def16a4adba))
* **canvas:** show a frame's content past its edge with clip off ([#475](https://github.com/erclx/frameboard/issues/475)) ([75c1377](https://github.com/erclx/frameboard/commit/75c1377adb588c32ad2de723768daa0a594a1cfa))
* **device:** give every body its hardware and each linked width a body ([#474](https://github.com/erclx/frameboard/issues/474)) ([5d5bf72](https://github.com/erclx/frameboard/commit/5d5bf72e81e48c4d904364946c55412287963a01))
* **layers:** hide and lock an element from its row ([#477](https://github.com/erclx/frameboard/issues/477)) ([25e16de](https://github.com/erclx/frameboard/commit/25e16de386e25e507573f17708613b9078e7e4f5))
* **place:** move an element dragged onto bare canvas to its own frame ([#479](https://github.com/erclx/frameboard/issues/479)) ([136c37a](https://github.com/erclx/frameboard/commit/136c37ac04b1cc3953516ec352fbe615e50a9ac4))
* **skill:** name tidy, composite capture, generate, and record verbs ([#481](https://github.com/erclx/frameboard/issues/481)) ([53e1de0](https://github.com/erclx/frameboard/commit/53e1de0c42846c8916588854d953a425351b0c87))
* **theme:** list a project's fonts in the theme tab and find more ([#483](https://github.com/erclx/frameboard/issues/483)) ([08b8685](https://github.com/erclx/frameboard/commit/08b868592d9e80f1d0708e363920bedfcf161601))


### Performance Improvements

* **canvas:** hold the zoom property through a zoom's steps ([#482](https://github.com/erclx/frameboard/issues/482)) ([a972bc4](https://github.com/erclx/frameboard/commit/a972bc4618ddaeb6f6822b9493384ae9ab002565))

## [0.51.0](https://github.com/erclx/frameboard/compare/v0.50.0...v0.51.0) (2026-11-24)


### Features

* **capture:** refresh a whole project archive in one call ([#473](https://github.com/erclx/frameboard/issues/473)) ([1fc460f](https://github.com/erclx/frameboard/commit/1fc460f2b171045a998d8bb7831391a616963c35))
* **fonts:** find and install an open font with its license ([#472](https://github.com/erclx/frameboard/issues/472)) ([0c267ee](https://github.com/erclx/frameboard/commit/0c267ee236dc379a08350a0973683efc9535eb46))
* **inspector:** ask for a slide on the empty Slides tab ([#468](https://github.com/erclx/frameboard/issues/468)) ([b0bbfe8](https://github.com/erclx/frameboard/commit/b0bbfe8a3432d69c5cdfd1b5f44ed98a9147adda))
* **titles:** fold marked letters into folder names ([#467](https://github.com/erclx/frameboard/issues/467)) ([240a329](https://github.com/erclx/frameboard/commit/240a329eb740af5297b357bd50013af095346b0c))
* **toast:** hold toasts while presenting and set actions at the right ([#470](https://github.com/erclx/frameboard/issues/470)) ([f3320c7](https://github.com/erclx/frameboard/commit/f3320c7380bea7292edb375f2d69a0226717a827))


### Bug Fixes

* **home:** draw one line on a hovered card and drop the folder glyph ([#469](https://github.com/erclx/frameboard/issues/469)) ([86b436b](https://github.com/erclx/frameboard/commit/86b436bfa058b75ca06e547c6121562c5f827527))

## [0.50.0](https://github.com/erclx/frameboard/compare/v0.49.0...v0.50.0) (2026-11-24)


### Features

* **board:** load frames in a process apart from the board ([#463](https://github.com/erclx/frameboard/issues/463)) ([97c3c32](https://github.com/erclx/frameboard/commit/97c3c329768e9e0308e18c542b95032795998ddb))
* **cli:** size an added frame from a -&lt;px&gt; name and show its device ([#462](https://github.com/erclx/frameboard/issues/462)) ([3d2e0fc](https://github.com/erclx/frameboard/commit/3d2e0fcdf0d318aae7e6161bc3a67b88cc8eb3da))
* **server:** recheck only the frames that changed at start ([#464](https://github.com/erclx/frameboard/issues/464)) ([91d28f5](https://github.com/erclx/frameboard/commit/91d28f59ecee71fef060eeeba0c08e8861ef5a6c))


### Bug Fixes

* **checks:** unblock the postcss and vitest bumps on Bun ([#459](https://github.com/erclx/frameboard/issues/459)) ([7cfb991](https://github.com/erclx/frameboard/commit/7cfb9917b87fa7ca4bc405ecdbbe3736bd19ceae))


### Performance Improvements

* **live:** render no unchanged frame again on a board message ([#465](https://github.com/erclx/frameboard/issues/465)) ([70570c1](https://github.com/erclx/frameboard/commit/70570c17ff8f763ff553fbc41f469310ce71b482))

## [0.49.0](https://github.com/erclx/frameboard/compare/v0.48.0...v0.49.0) (2026-11-20)


### Features

* **skill:** name devices, remove, preview, kit save, and locked frames ([#443](https://github.com/erclx/frameboard/issues/443)) ([2158625](https://github.com/erclx/frameboard/commit/21586254a9f48e2a1e390401b510adfc0efc0992))
* **web:** add the README clip grid and move the landing media to arc B ([#444](https://github.com/erclx/frameboard/issues/444)) ([ce4646d](https://github.com/erclx/frameboard/commit/ce4646d98254b6fbfd3fcc89a244ee2c93177349))
* **web:** link the Play and Design kits themes cells to their docs ([#450](https://github.com/erclx/frameboard/issues/450)) ([147030b](https://github.com/erclx/frameboard/commit/147030bbcaaded950bb81417f60972f980ec9c9b))


### Bug Fixes

* **place:** remove a new empty Text left open through a board reload ([#449](https://github.com/erclx/frameboard/issues/449)) ([7f2bde7](https://github.com/erclx/frameboard/commit/7f2bde78a30f68f312caefe728fa79e16329de3a))

## [0.48.0](https://github.com/erclx/frameboard/compare/v0.47.0...v0.48.0) (2026-11-20)


### Features

* **device:** draw the scroll rail beside a turned fixed phone ([#439](https://github.com/erclx/frameboard/issues/439)) ([f68ea89](https://github.com/erclx/frameboard/commit/f68ea89333a7784104a711929ccecdeaba089362))
* **dev:** split shared append files and keep unchanged reference PNGs ([#442](https://github.com/erclx/frameboard/issues/442)) ([3094826](https://github.com/erclx/frameboard/commit/30948264e9088854d168f49613c30f56c945fd0f))


### Bug Fixes

* **home:** leave room for a card ring in an open folder ([#438](https://github.com/erclx/frameboard/issues/438)) ([e94997a](https://github.com/erclx/frameboard/commit/e94997a393d48aa7921fee296b9edb91d84f478e))
* **inspector:** read a new empty Text as text in Layers ([#437](https://github.com/erclx/frameboard/issues/437)) ([f24a39e](https://github.com/erclx/frameboard/commit/f24a39ecf0098ad8571b6f2de5cf932e81dc6e86))

## [0.47.0](https://github.com/erclx/frameboard/compare/v0.46.0...v0.47.0) (2026-11-19)


### Features

* **device:** inset a turned foldable's page on its island side ([#434](https://github.com/erclx/frameboard/issues/434)) ([437be95](https://github.com/erclx/frameboard/commit/437be95810b9464fab5434c0d7f2879b89aefac9))
* **device:** inset a turned phone's page on both short sides ([#429](https://github.com/erclx/frameboard/issues/429)) ([969495c](https://github.com/erclx/frameboard/commit/969495c2962b0f9d5ed25ad1f3fd2e0f93b85f6f))
* **place:** open new text as a bare caret, drop small selection marks ([#435](https://github.com/erclx/frameboard/issues/435)) ([4637ee1](https://github.com/erclx/frameboard/commit/4637ee170d24facd5e6018f3c0f339c6cb3baa6f))


### Bug Fixes

* **device:** draw no overflow ghosts under any shown device body ([#432](https://github.com/erclx/frameboard/issues/432)) ([5e23422](https://github.com/erclx/frameboard/commit/5e23422a00a90f1d2993051326b1bb7b141248d5))
* **edit:** place the caret where a click lands in an open text edit ([#433](https://github.com/erclx/frameboard/issues/433)) ([98630c9](https://github.com/erclx/frameboard/commit/98630c9d66edee8dd03dea7283755d550e0add6e))
* **edit:** write one padding only once all four sides are inline ([#430](https://github.com/erclx/frameboard/issues/430)) ([64e7235](https://github.com/erclx/frameboard/commit/64e72358fe2cf1e38fff8a10270a671a51aa9c4a))

## [0.46.0](https://github.com/erclx/frameboard/compare/v0.45.0...v0.46.0) (2026-11-19)


### Features

* **assets:** run generate from the assets tab ([#428](https://github.com/erclx/frameboard/issues/428)) ([6720a83](https://github.com/erclx/frameboard/commit/6720a8321d33dbe96ac306be36ed5ed49a9e7212))
* **device:** push the frames to its right when a fold or turn grows one ([#425](https://github.com/erclx/frameboard/issues/425)) ([d0ab297](https://github.com/erclx/frameboard/commit/d0ab297b8d898d6ab307906abdd75d03a54bc430))
* **home:** add a project from an open folder ([#422](https://github.com/erclx/frameboard/issues/422)) ([1b839ef](https://github.com/erclx/frameboard/commit/1b839ef4eaaa1331f8f1ce319c7100150cd887ab))
* **inspector:** reword the widths row and the theme source note ([#421](https://github.com/erclx/frameboard/issues/421)) ([6af4e78](https://github.com/erclx/frameboard/commit/6af4e78f6edf808be78e1e4c1c67ef61785287a1))
* **menus:** open menus in empty list space, lead with Use auto layout ([#424](https://github.com/erclx/frameboard/issues/424)) ([3841ab6](https://github.com/erclx/frameboard/commit/3841ab6bd73faeceb16f8ef686447392b6bbeb98))


### Bug Fixes

* **assets:** rename a file's layer with it and keep Find's search ([#423](https://github.com/erclx/frameboard/issues/423)) ([37d50c6](https://github.com/erclx/frameboard/commit/37d50c6ebe2d2d126061909b0eb2db0a62350772))
* **place:** show a drop ghost, fit dropped media, and shorten padding ([#427](https://github.com/erclx/frameboard/issues/427)) ([bb7ae42](https://github.com/erclx/frameboard/commit/bb7ae425cc076816fd6247a6e81c524a2d073037))

## [0.45.0](https://github.com/erclx/frameboard/compare/v0.44.0...v0.45.0) (2026-11-19)


### Features

* **assets:** find and save Poly Haven models from the Find tab ([#416](https://github.com/erclx/frameboard/issues/416)) ([b3e56ec](https://github.com/erclx/frameboard/commit/b3e56ec9c9aa3fe35f32f3daaa2fb78204bbaa04))
* **bridge:** move the motion, present, and Play reads behind the bridge ([#413](https://github.com/erclx/frameboard/issues/413)) ([db394cd](https://github.com/erclx/frameboard/commit/db394cdd8280894e89f09c481fc0c88686bb158e))
* **device:** turn a foldable through each pose with Rotate and --turn ([#418](https://github.com/erclx/frameboard/issues/418)) ([a31250b](https://github.com/erclx/frameboard/commit/a31250b24d1f431bcb3b38e24be8e6add7d3ac25))
* **device:** turn a phone or tablet landscape with Rotate and --turn ([#414](https://github.com/erclx/frameboard/issues/414)) ([92e2e4a](https://github.com/erclx/frameboard/commit/92e2e4a7ba195649779a31497bab7f165dfdab83))
* **image:** generate images on a local ComfyUI server ([#417](https://github.com/erclx/frameboard/issues/417)) ([3d13f6b](https://github.com/erclx/frameboard/commit/3d13f6bbe2e76a451a87cddffb0aa250bc7e5c89))
* **models:** generate a 3D model from a picture on a local ComfyUI ([#419](https://github.com/erclx/frameboard/issues/419)) ([370952d](https://github.com/erclx/frameboard/commit/370952d7fdeae6be992f4eaed81ad3566492f28b))
* **server:** serve frames from their own port so a frame cannot write ([#420](https://github.com/erclx/frameboard/issues/420)) ([a00a9a4](https://github.com/erclx/frameboard/commit/a00a9a4c3877c2e873b08e74c41dbb9580de0fd5))

## [0.44.0](https://github.com/erclx/frameboard/compare/v0.43.0...v0.44.0) (2026-11-19)


### Features

* **assets:** place, rename, replace, or delete an asset from its tile ([#410](https://github.com/erclx/frameboard/issues/410)) ([93a0f26](https://github.com/erclx/frameboard/commit/93a0f2691e4f32afe87c92891fbf8278e0fd1cb2))
* **inspector:** name a model's turns and hint at turning it by hand ([#405](https://github.com/erclx/frameboard/issues/405)) ([1a25ef3](https://github.com/erclx/frameboard/commit/1a25ef340b692427949665dbdf75208e35e3d7e9))
* **models:** add model find over Poly Haven's CC0 models ([#408](https://github.com/erclx/frameboard/issues/408)) ([182644f](https://github.com/erclx/frameboard/commit/182644ffc25d5d114a07b0bcc1cabba49770ec36))
* **present:** ring the grid's keys alone and show every slide's notes ([#412](https://github.com/erclx/frameboard/issues/412)) ([611701c](https://github.com/erclx/frameboard/commit/611701c9beedafd2d41bbf98f55f9e4316fafcdb))
* **present:** scroll a page-tall phone frame at one screen ([#409](https://github.com/erclx/frameboard/issues/409)) ([4f1628b](https://github.com/erclx/frameboard/commit/4f1628b15af9890b1c078a145f344046d67686ee))
* **skill:** add draw references for devices, tilt, media, speaker notes ([#411](https://github.com/erclx/frameboard/issues/411)) ([6463f4c](https://github.com/erclx/frameboard/commit/6463f4cb9cb381560885aa5a1036cb3df16ff322))


### Bug Fixes

* **live:** measure a frame placed while a waiting batch scans the board ([#407](https://github.com/erclx/frameboard/issues/407)) ([cd9bfb3](https://github.com/erclx/frameboard/commit/cd9bfb3dff82948ddb524f15074287e82bb3a898))

## [0.43.0](https://github.com/erclx/frameboard/compare/v0.42.0...v0.43.0) (2026-11-19)


### Features

* **bridge:** move the frame chrome reads behind the frame bridge ([#402](https://github.com/erclx/frameboard/issues/402)) ([6aaff44](https://github.com/erclx/frameboard/commit/6aaff44158cd8c145d0ac89809d33ca804eb83e7))
* **device:** draw the phone body and start its page under a status bar ([#403](https://github.com/erclx/frameboard/issues/403)) ([df18152](https://github.com/erclx/frameboard/commit/df18152f00cf9093b6f213004922713f7837bd18))
* **home:** pulse a thumbnail grey until its capture loads ([#399](https://github.com/erclx/frameboard/issues/399)) ([3dc38c8](https://github.com/erclx/frameboard/commit/3dc38c879a957da404fa042107f7b2ced4efd4f6))


### Bug Fixes

* **assets:** drag tiles by their picture and tidy Find and Files ([#400](https://github.com/erclx/frameboard/issues/400)) ([47f7c11](https://github.com/erclx/frameboard/commit/47f7c116628480afdd27709cc4dc217adae5c3f8))
* **canvas:** reveal a grown foldable and hold Layers rows on a re-read ([#398](https://github.com/erclx/frameboard/issues/398)) ([1f0d3ec](https://github.com/erclx/frameboard/commit/1f0d3ec029d099979ad99c456451cfa344337123))

## [0.42.0](https://github.com/erclx/frameboard/compare/v0.41.0...v0.42.0) (2026-11-18)


### Features

* **kits:** add kits from the Theme tab and set one per frame ([#395](https://github.com/erclx/frameboard/issues/395)) ([213cd5a](https://github.com/erclx/frameboard/commit/213cd5ac39c8ee018155db405513f017f8ec5956))
* **kits:** add kits to a project and set one per frame ([#393](https://github.com/erclx/frameboard/issues/393)) ([bff73ab](https://github.com/erclx/frameboard/commit/bff73ab5e688bd142bc6d2fd2674aa27fbed271c))
* **models:** place a 3D model in a frame and stage it by hand ([#396](https://github.com/erclx/frameboard/issues/396)) ([e9f9ef5](https://github.com/erclx/frameboard/commit/e9f9ef5e3399343d197add8852dba6e5a0177d8b))


### Bug Fixes

* **bridge:** wait 5 s for a frame's reply before dropping it ([#391](https://github.com/erclx/frameboard/issues/391)) ([03779c0](https://github.com/erclx/frameboard/commit/03779c08eb2137263d72b3bb53f39bda9c1fc996))

## [0.41.0](https://github.com/erclx/frameboard/compare/v0.40.0...v0.41.0) (2026-11-18)


### Features

* **board:** tidy video switches, Layers range select, and home loading ([#382](https://github.com/erclx/frameboard/issues/382)) ([fe611cd](https://github.com/erclx/frameboard/commit/fe611cdd0b520809ce9e82314c74dc42b668760e))
* **device:** add a foldable device that folds one frame ([#383](https://github.com/erclx/frameboard/issues/383)) ([53c767b](https://github.com/erclx/frameboard/commit/53c767b4944cc10e80a793275f1a2efb2744293d))
* **inspector:** pick slide transitions and step effects from tiles ([#385](https://github.com/erclx/frameboard/issues/385)) ([205211f](https://github.com/erclx/frameboard/commit/205211fbd97358d94436ded5c0dd163889e1103c))
* **inspector:** tilt an element in its own 3D section ([#384](https://github.com/erclx/frameboard/issues/384)) ([79df2ba](https://github.com/erclx/frameboard/commit/79df2baae9296182c14fefbb9443d372a548b75a))
* **present:** open a presenter view in a second window ([#386](https://github.com/erclx/frameboard/issues/386)) ([fedf6e8](https://github.com/erclx/frameboard/commit/fedf6e880f526f459695b4f55dd5df418f8c277b))


### Bug Fixes

* **present:** fit a device's edge and drop shadow inside the window ([#390](https://github.com/erclx/frameboard/issues/390)) ([c9bfc0a](https://github.com/erclx/frameboard/commit/c9bfc0a55eb6355ca0b0a180d75dc34cf2398128))
* **test:** find each browser test's frame by its iframe id ([#389](https://github.com/erclx/frameboard/issues/389)) ([d144dd6](https://github.com/erclx/frameboard/commit/d144dd6a4e8158f5cb19ff70b3d297b2857e0ea5))

## [0.40.0](https://github.com/erclx/frameboard/compare/v0.39.0...v0.40.0) (2026-11-18)


### Features

* **assets:** find and save public domain images from the Assets tab ([#380](https://github.com/erclx/frameboard/issues/380)) ([03ec699](https://github.com/erclx/frameboard/commit/03ec6990a01fb5fec98ed4f820568ca52ef13f18))
* **board:** edit a run of text beside a child element in place ([#375](https://github.com/erclx/frameboard/issues/375)) ([d15be67](https://github.com/erclx/frameboard/commit/d15be677cff0a04f579992b042a4d46f2d12bc02))
* **board:** hold the loading view's menus shut until the live board ([#372](https://github.com/erclx/frameboard/issues/372)) ([c2aff00](https://github.com/erclx/frameboard/commit/c2aff00cba308d22f9ef0426d7adbfb37932d428))
* **board:** write a speaker note under each slide ([#379](https://github.com/erclx/frameboard/issues/379)) ([ada75fb](https://github.com/erclx/frameboard/commit/ada75fb79c6bd6dbb5176b8a29aeee85accd7d90))
* **bridge:** move text in place onto a message bridge inside each frame ([#374](https://github.com/erclx/frameboard/issues/374)) ([297555d](https://github.com/erclx/frameboard/commit/297555d9ae30a432f7cee0c3375aaf39a43cc2a2))
* **bridge:** read elements and the inspector through the frame bridge ([#381](https://github.com/erclx/frameboard/issues/381)) ([5436c35](https://github.com/erclx/frameboard/commit/5436c3597038175ac781c448cef08b2f58db79e0))
* **image:** find, generate, and save images with a license file ([#377](https://github.com/erclx/frameboard/issues/377)) ([b82da21](https://github.com/erclx/frameboard/commit/b82da21c237f2178b0a1b84d91252989a0656c80))
* **present:** open a grid of every slide on G and jump to one ([#376](https://github.com/erclx/frameboard/issues/376)) ([3425c11](https://github.com/erclx/frameboard/commit/3425c1102c5c5b7d02753360aee516287cbd58de))


### Bug Fixes

* **board:** round a device frame's screen to its bezel corners ([#371](https://github.com/erclx/frameboard/issues/371)) ([b3be15f](https://github.com/erclx/frameboard/commit/b3be15fb7a83b01799b628f77755f209c70a67c2))
* **cli:** print the kits block in the human form of docs ([#378](https://github.com/erclx/frameboard/issues/378)) ([0b01d4a](https://github.com/erclx/frameboard/commit/0b01d4a5fcd0cbfc7e7552e6612cfea465ca28ed))

## [0.39.0](https://github.com/erclx/frameboard/compare/v0.38.0...v0.39.0) (2026-11-18)


### Features

* **board:** place a device frame with its body clear of its neighbor ([#367](https://github.com/erclx/frameboard/issues/367)) ([3804607](https://github.com/erclx/frameboard/commit/3804607e0330d99a90a752abc6fcd9aefbe1ec80))
* **board:** pulse a grey block over a frame still loading past a second ([#369](https://github.com/erclx/frameboard/issues/369)) ([1c56c42](https://github.com/erclx/frameboard/commit/1c56c424ec027b7e93d879948310b7cb17c1dd41))
* **controls:** tune drawn controls in Play and keep their values ([#354](https://github.com/erclx/frameboard/issues/354)) ([4f74e83](https://github.com/erclx/frameboard/commit/4f74e835ac629442557888f58e06d1653c29bb54))
* **kits:** pick a project's look from design kit preview cards ([#356](https://github.com/erclx/frameboard/issues/356)) ([b113ac1](https://github.com/erclx/frameboard/commit/b113ac189dead29bddd790f605b4ff19fd633a2d))
* **server:** send the first board ahead of the start measure ([#365](https://github.com/erclx/frameboard/issues/365)) ([b730f15](https://github.com/erclx/frameboard/commit/b730f15975efc7a01ac392996d99d7f4fec9486e))


### Bug Fixes

* **board:** leave an entered frame on Esc from a focused field ([#364](https://github.com/erclx/frameboard/issues/364)) ([43eefd1](https://github.com/erclx/frameboard/commit/43eefd1b74b3d6fa19c52acaa324b2b28148b167))
* **home:** run the folder tab's fill into the card to close its seam ([#368](https://github.com/erclx/frameboard/issues/368)) ([e9cd01a](https://github.com/erclx/frameboard/commit/e9cd01a7c5dc7ab474cf52cde09349840035481c))

## [0.38.0](https://github.com/erclx/frameboard/compare/v0.37.0...v0.38.0) (2026-11-16)


### Features

* **canvas:** keep the frame through a drop and leave no outline trail ([#346](https://github.com/erclx/frameboard/issues/346)) ([1469b85](https://github.com/erclx/frameboard/commit/1469b85a7820c2f73561cd73c2fbd00854861b7f))
* **checks:** report a frame script naming a board route ([#351](https://github.com/erclx/frameboard/issues/351)) ([54c38b4](https://github.com/erclx/frameboard/commit/54c38b4c90fd43a0f420edab1796ebd3b0b23082))
* **device:** draw the device a frame's width names behind one switch ([#349](https://github.com/erclx/frameboard/issues/349)) ([597ddfc](https://github.com/erclx/frameboard/commit/597ddfc4ae15cad9ad0a2357bc928c8ac413ef10))
* **home:** give projects a free title and cards their corner buttons ([#347](https://github.com/erclx/frameboard/issues/347)) ([17443fa](https://github.com/erclx/frameboard/commit/17443fa3dd5b0888a9b6421461a9d3957bcb0fe7))
* **present:** keep the present bar one width across a deck ([#350](https://github.com/erclx/frameboard/issues/350)) ([389ee2d](https://github.com/erclx/frameboard/commit/389ee2d3095912061f52496fbf921ae377e26344))
* **shell:** draw the home and board chrome while the board loads ([#352](https://github.com/erclx/frameboard/issues/352)) ([e172273](https://github.com/erclx/frameboard/commit/e172273e1e9cd599574dd544465cb6ce664755ba))
* **skill:** route the draw skill's features to reference files ([#353](https://github.com/erclx/frameboard/issues/353)) ([f40f58b](https://github.com/erclx/frameboard/commit/f40f58b91b7ca69ef09875e5f360277b0a860bf1))

## [0.37.0](https://github.com/erclx/frameboard/compare/v0.36.0...v0.37.0) (2026-11-16)


### Features

* **canvas:** resize containers, select on click, drop Place toggle ([#344](https://github.com/erclx/frameboard/issues/344)) ([a96a917](https://github.com/erclx/frameboard/commit/a96a917eee16337ee1aed3a4ce55baf6e75ea193))
* **inspector:** group the right panel into Design, Slides, Export tabs ([#342](https://github.com/erclx/frameboard/issues/342)) ([fca051b](https://github.com/erclx/frameboard/commit/fca051be1c47e7e22a2ba5cf9f63994be57474ac))
* **inspector:** set a stroke's width and keep paint off dead tokens ([#343](https://github.com/erclx/frameboard/issues/343)) ([cfc26e3](https://github.com/erclx/frameboard/commit/cfc26e3d910b7e24f7148322ddd86c2c914c8b80))


### Bug Fixes

* **capture:** stop a full sweep painting a stray toast ([#337](https://github.com/erclx/frameboard/issues/337)) ([f24c272](https://github.com/erclx/frameboard/commit/f24c272eb3e1e221358243dc5db182630f8dce4f))
* **test-lock:** stop a clock step sparing the kill's live processes ([#339](https://github.com/erclx/frameboard/issues/339)) ([8a4f7f1](https://github.com/erclx/frameboard/commit/8a4f7f10d30a729716a5f2629a512cfaa9524cce))

## [0.36.0](https://github.com/erclx/frameboard/compare/v0.35.0...v0.36.0) (2026-11-14)


### Features

* **checks:** list a project's turned-off rules and turn one back on ([#330](https://github.com/erclx/frameboard/issues/330)) ([ba80835](https://github.com/erclx/frameboard/commit/ba808351abf834fa4474290a6285c35d3e43447a))
* **inspector:** name exported files and export one element ([#326](https://github.com/erclx/frameboard/issues/326)) ([977a660](https://github.com/erclx/frameboard/commit/977a660bdbd10b397dd685aff2ce3b82e3ceba99))
* **inspector:** set a frame's linked widths by hand ([#329](https://github.com/erclx/frameboard/issues/329)) ([83a0613](https://github.com/erclx/frameboard/commit/83a06139d19e884dc9de74568dc94d30d111ff64))
* **present:** let a project add its own slide transition ([#327](https://github.com/erclx/frameboard/issues/327)) ([198a2ce](https://github.com/erclx/frameboard/commit/198a2cef2f3077b016020cfb3a00e36e7b4ef0f9))
* **test-lock:** kill a run past its time limit and admit two at once ([#334](https://github.com/erclx/frameboard/issues/334)) ([3d40b99](https://github.com/erclx/frameboard/commit/3d40b99cca2fe9ea81a84e4feae0f60b0b02a6d9))


### Bug Fixes

* **faces:** let parallel runs fill a cold faces folder at once ([#333](https://github.com/erclx/frameboard/issues/333)) ([5db1566](https://github.com/erclx/frameboard/commit/5db1566b5ffc0df4e4c078f18790f0ee374099a2))
* **home:** fit the open folder's rename field to its name ([#336](https://github.com/erclx/frameboard/issues/336)) ([c645b5b](https://github.com/erclx/frameboard/commit/c645b5b75f5bff2a43f99a65bd88346e33c3fc07))
* **inspector:** keep the video section mounted across its own write ([#332](https://github.com/erclx/frameboard/issues/332)) ([d4ea5f1](https://github.com/erclx/frameboard/commit/d4ea5f12a61ff70e97439ae7d8c0544f119b7dd2))
* **layers:** tint selected rows, ring on keyboard focus, fit every page ([#331](https://github.com/erclx/frameboard/issues/331)) ([2ad3073](https://github.com/erclx/frameboard/commit/2ad30734adca3c961a9a37b0dd78f82f8c4ecbde))

## [0.35.0](https://github.com/erclx/frameboard/compare/v0.34.0...v0.35.0) (2026-11-13)


### Features

* **canvas:** frame a dropped tile, add video controls, inset the bar ([#325](https://github.com/erclx/frameboard/issues/325)) ([d1500a9](https://github.com/erclx/frameboard/commit/d1500a9ee879d1d21388e0d51325daad3d0d3320))
* **checks:** add quiet warning marks and a per-project rule off switch ([#323](https://github.com/erclx/frameboard/issues/323)) ([ae9a388](https://github.com/erclx/frameboard/commit/ae9a388ee93a4128e8bac5a09e956724f973918b))
* **cli:** close four agent gaps in check, remove, and capture ([#322](https://github.com/erclx/frameboard/issues/322)) ([ea15f5e](https://github.com/erclx/frameboard/commit/ea15f5ea2be02c0310f956f7c0d8a986854a2b41))

## [0.34.0](https://github.com/erclx/frameboard/compare/v0.33.0...v0.34.0) (2026-11-13)


### Features

* **canvas:** move, align, and wrap several elements together ([#321](https://github.com/erclx/frameboard/issues/321)) ([cbf6f28](https://github.com/erclx/frameboard/commit/cbf6f280bf0c68419d1477180ed93b9354582852))
* **home:** add a folder pen, delete Undo toast, and a Pinned label ([#319](https://github.com/erclx/frameboard/issues/319)) ([e90e609](https://github.com/erclx/frameboard/commit/e90e609876ae5a5f3ed319edd69961ba83f5c2bd))
* **present:** add slide transitions and steps inside a slide ([#320](https://github.com/erclx/frameboard/issues/320)) ([ce25a15](https://github.com/erclx/frameboard/commit/ce25a153da35f8ba21b036a207d061bb5f6928e5))


### Bug Fixes

* **board:** drop scroll frame ghosts, keep screen height, end Play ([#316](https://github.com/erclx/frameboard/issues/316)) ([c33b204](https://github.com/erclx/frameboard/commit/c33b204956a49ec51119f20f1f31c824ddf21575))
* **drive:** carry seeded pages through a drive copy rebuild ([#318](https://github.com/erclx/frameboard/issues/318)) ([667e577](https://github.com/erclx/frameboard/commit/667e577746ce1c41ac096ced3a02ce8e4dd9c2b3))

## [0.33.0](https://github.com/erclx/frameboard/compare/v0.32.0...v0.33.0) (2026-11-13)


### Features

* **canvas:** draw a phone or tablet bezel around a frame ([#311](https://github.com/erclx/frameboard/issues/311)) ([11221f0](https://github.com/erclx/frameboard/commit/11221f09ca3338682e4b3630dba06f639d6bfa9b))
* **canvas:** edit text in one double-click and preview dragged shapes ([#314](https://github.com/erclx/frameboard/issues/314)) ([b572c83](https://github.com/erclx/frameboard/commit/b572c836ec4c7a551b645ca10ec0c638e45e8f74))
* **inspector:** add a tokenless stroke and swap raw colors for tokens ([#315](https://github.com/erclx/frameboard/issues/315)) ([3271820](https://github.com/erclx/frameboard/commit/3271820b4ed44218303f2aec38de6266333dea8c))
* **present:** present in reading order with a scale cap and fixed bar ([#313](https://github.com/erclx/frameboard/issues/313)) ([9e54d07](https://github.com/erclx/frameboard/commit/9e54d07f19350fac641943f565181a8df6d123e1))
* **preview:** open a project's frames on a phone over the local network ([#312](https://github.com/erclx/frameboard/issues/312)) ([42adb6b](https://github.com/erclx/frameboard/commit/42adb6b702f76a1e205320f58e17fe8b26d4ae40))


### Bug Fixes

* **history:** queue a discrete undo or redo pressed while a step is out ([#307](https://github.com/erclx/frameboard/issues/307)) ([80cc6da](https://github.com/erclx/frameboard/commit/80cc6dac0b902c73489f699c0b41a5a7621efde0))
* **inspector:** keep a picked color when a Layers drag follows ([#310](https://github.com/erclx/frameboard/issues/310)) ([e16e630](https://github.com/erclx/frameboard/commit/e16e6300ce36e69344bf3e44f89b99878c9f9909))

## [0.32.0](https://github.com/erclx/frameboard/compare/v0.31.0...v0.32.0) (2026-11-12)


### Features

* **canvas:** scroll, set the height mode of, and open frames alone ([#302](https://github.com/erclx/frameboard/issues/302)) ([a3c9847](https://github.com/erclx/frameboard/commit/a3c9847516661901adc07c1da5296cf7a960e07c))
* **canvas:** scrub and filmstrip a frame's motion on the board ([#306](https://github.com/erclx/frameboard/issues/306)) ([bca392f](https://github.com/erclx/frameboard/commit/bca392fbd914bf0a58e9b0d06f319f4ebea3afdd))
* **capture:** capture a frame's motion at chosen moments ([#300](https://github.com/erclx/frameboard/issues/300)) ([3348658](https://github.com/erclx/frameboard/commit/3348658342f207918eaa313baaced04260c192ac))
* **present:** present a page's frames full screen one at a time ([#305](https://github.com/erclx/frameboard/issues/305)) ([c6e65a1](https://github.com/erclx/frameboard/commit/c6e65a1014543ddc6326a71d638c74e3332010d4))


### Bug Fixes

* **fit:** refuse content that draws taller at the height fit answers ([#298](https://github.com/erclx/frameboard/issues/298)) ([d0f2e52](https://github.com/erclx/frameboard/commit/d0f2e52fdb368b67578104b85b9ab9baa08e6a83))
* **notes:** label a message You only when the viewer wrote it ([#297](https://github.com/erclx/frameboard/issues/297)) ([7cbd44a](https://github.com/erclx/frameboard/commit/7cbd44a70f6684e5a4111876974154213c72d8c2))
* **server:** wait out close and break dead locks under a guard ([#304](https://github.com/erclx/frameboard/issues/304)) ([5fe598f](https://github.com/erclx/frameboard/commit/5fe598fa8d77ecd255320145cdfab1c6a5d655dc))
* **shell:** name triggers by their text and keep keyboard focus in reach ([#299](https://github.com/erclx/frameboard/issues/299)) ([a037837](https://github.com/erclx/frameboard/commit/a037837f9b2d764f1890ed26ba5f5ff9eabd52ee))

## [0.31.0](https://github.com/erclx/frameboard/compare/v0.30.0...v0.31.0) (2026-11-11)


### Features

* **assets:** file audio under its own kind chip ([#282](https://github.com/erclx/frameboard/issues/282)) ([395eaf0](https://github.com/erclx/frameboard/commit/395eaf0e77626415e803866e3c22cba3c502784d))
* **canvas:** hold the page left behind until the new one is live ([#287](https://github.com/erclx/frameboard/issues/287)) ([17f52f7](https://github.com/erclx/frameboard/commit/17f52f79c512e393ebd40efe298f85b992889c9d))
* **canvas:** yield the empty page notice to reserved boxes ([#283](https://github.com/erclx/frameboard/issues/283)) ([49c0866](https://github.com/erclx/frameboard/commit/49c08665e5df17a1bd7c0e2f4c5726995e6d08da))
* **layout:** hold a scrolling frame at a screen height ([#291](https://github.com/erclx/frameboard/issues/291)) ([07b589e](https://github.com/erclx/frameboard/commit/07b589ed1e4a183df79fb57c240c7b92012f0ad6))
* **layout:** show one frame file at several widths ([#294](https://github.com/erclx/frameboard/issues/294)) ([0620830](https://github.com/erclx/frameboard/commit/06208301571ffd93a81c46beaf76fadaf28060bb))
* **references:** file a design reference one folder deeper ([#288](https://github.com/erclx/frameboard/issues/288)) ([28dfea4](https://github.com/erclx/frameboard/commit/28dfea4cbb63cfe5e34fa86fc5d86c4efd895ac6))
* **shortcuts:** repeat held nudges, pans, zoom, undo, and redo ([#289](https://github.com/erclx/frameboard/issues/289)) ([f1b9e18](https://github.com/erclx/frameboard/commit/f1b9e188acf3b1b28b56ca80d3355bf9baa18e50))


### Bug Fixes

* **fit:** read content at a reference height and settle each resize ([#284](https://github.com/erclx/frameboard/issues/284)) ([72fc390](https://github.com/erclx/frameboard/commit/72fc39086e40f9b1696759f7a52f5a51672c84da))
* **labels:** match the theme marker's name and raise label focus rings ([#290](https://github.com/erclx/frameboard/issues/290)) ([c098dd9](https://github.com/erclx/frameboard/commit/c098dd98ece7ef24178f6f189c333d084a457719))


### Performance Improvements

* **frames:** revalidate project assets instead of refetching per frame ([#285](https://github.com/erclx/frameboard/issues/285)) ([91c3eda](https://github.com/erclx/frameboard/commit/91c3eda953f18b655e62e2d0b9c7950c16ecacf8))

## [0.30.0](https://github.com/erclx/frameboard/compare/v0.29.0...v0.30.0) (2026-11-11)


### Features

* **canvas:** stage frame mounts and cache faces under the release ([#280](https://github.com/erclx/frameboard/issues/280)) ([ec707c2](https://github.com/erclx/frameboard/commit/ec707c2deb8f6d1f96a45378f0ef88e5445d6451))
* **capture:** wait for images to decode and animations to settle ([#271](https://github.com/erclx/frameboard/issues/271)) ([0999c9e](https://github.com/erclx/frameboard/commit/0999c9e8f9eaed831ed923005738a23382600545))
* **checks:** warn on text under a minimum contrast ratio ([#278](https://github.com/erclx/frameboard/issues/278)) ([f12f571](https://github.com/erclx/frameboard/commit/f12f571fa98f02a41abc511c732f5fcef0031b3e))
* **claims:** reserve planned frames on the board before writing them ([#272](https://github.com/erclx/frameboard/issues/272)) ([b402389](https://github.com/erclx/frameboard/commit/b402389b72e4eded9ac0b6f148bb8398a8c22858))
* **cli:** add project group and archive verbs ([#279](https://github.com/erclx/frameboard/issues/279)) ([af61bc6](https://github.com/erclx/frameboard/commit/af61bc64ec2941adf7c112c9d96c94cb8caf1575))
* **media:** add video posters, media controls, and audio placement ([#275](https://github.com/erclx/frameboard/issues/275)) ([28d18c1](https://github.com/erclx/frameboard/commit/28d18c11ab55dc2639dc2820d73397219e7faf4f))


### Bug Fixes

* **clipboard:** run overlapping WSL copies one at a time ([#277](https://github.com/erclx/frameboard/issues/277)) ([ef3ab41](https://github.com/erclx/frameboard/commit/ef3ab4198b3e19f7ca56f012a98983673af96b09))
* **readme:** clear the corner smudge from the light loop and both stills ([#270](https://github.com/erclx/frameboard/issues/270)) ([5937c2a](https://github.com/erclx/frameboard/commit/5937c2a79470cdfaa196d0e06efccfba796d4c9d))

## [0.29.0](https://github.com/erclx/frameboard/compare/v0.28.0...v0.29.0) (2026-11-11)


### Features

* **canvas:** step between frames from the chip and reveal on click ([#267](https://github.com/erclx/frameboard/issues/267)) ([36f0215](https://github.com/erclx/frameboard/commit/36f021581e1faeeefb793272b55d68171a6a6ab9))
* **home:** add a folder menu, a tab title count, and toast keycaps ([#268](https://github.com/erclx/frameboard/issues/268)) ([f06a69f](https://github.com/erclx/frameboard/commit/f06a69fd70109d6f3fc3513af50ef691d587a1ec))
* **play:** keep the board moving until a frame is entered ([#266](https://github.com/erclx/frameboard/issues/266)) ([ad164bf](https://github.com/erclx/frameboard/commit/ad164bfcc326180bd73e9c02e18ac6977c74314f))
* **web:** rebuild the landing page to the drive's redesign ([#258](https://github.com/erclx/frameboard/issues/258)) ([388852d](https://github.com/erclx/frameboard/commit/388852d01582477c83613daef7d37e61c0cb2d25))


### Bug Fixes

* **checks:** count custom properties a frame script writes as declared ([#265](https://github.com/erclx/frameboard/issues/265)) ([74d1d88](https://github.com/erclx/frameboard/commit/74d1d8846f9d3b737c92f78b854cc39f3c1bbac7))
* **web:** clear three landing defects and redraw the landing record ([#262](https://github.com/erclx/frameboard/issues/262)) ([1571d24](https://github.com/erclx/frameboard/commit/1571d248f0a45fa1a23853a0a156fe8e143c37a7))

## [0.28.0](https://github.com/erclx/frameboard/compare/v0.27.0...v0.28.0) (2026-11-05)


### Features

* **canvas:** cancel section, carry, and marquee drags on Escape ([#242](https://github.com/erclx/frameboard/issues/242)) ([2fefab6](https://github.com/erclx/frameboard/commit/2fefab6cb516ca544e1226f5dc2274d8dde10a6a))
* **inspector:** select the elements using a selection color ([#243](https://github.com/erclx/frameboard/issues/243)) ([4e1883d](https://github.com/erclx/frameboard/commit/4e1883db089ce860e1a571d7b2efa39530693c88))
* **toolbar:** fold the bar in stages to fit its column ([#246](https://github.com/erclx/frameboard/issues/246)) ([7fa3669](https://github.com/erclx/frameboard/commit/7fa366911f1868c1b113cb312c6ce855293f24e8))


### Bug Fixes

* **design:** draw the fill token on the remaining blue references ([#241](https://github.com/erclx/frameboard/issues/241)) ([db3f484](https://github.com/erclx/frameboard/commit/db3f48406dbed4a34ee40a9a410051b7b3d875d7))

## [0.27.0](https://github.com/erclx/frameboard/compare/v0.26.0...v0.27.0) (2026-11-05)


### Features

* **canvas:** cancel a frame move or resize on Escape ([#234](https://github.com/erclx/frameboard/issues/234)) ([aed413f](https://github.com/erclx/frameboard/commit/aed413f9e43a9733c7babc47d36063f4bc967153))
* **canvas:** show a resize cursor over corner marks ([#236](https://github.com/erclx/frameboard/issues/236)) ([ca445c5](https://github.com/erclx/frameboard/commit/ca445c5592b29c12b15c3f357d8dd256eed5ab78))
* **selection:** select and edit several elements in one frame ([#238](https://github.com/erclx/frameboard/issues/238)) ([456f392](https://github.com/erclx/frameboard/commit/456f3926715fbe59a647cd32da0475144676d64a))


### Bug Fixes

* **board:** hold 4.5:1 on white-on-blue controls with the fill token ([#237](https://github.com/erclx/frameboard/issues/237)) ([dc75b7e](https://github.com/erclx/frameboard/commit/dc75b7ea807bb13369c286306b25a0ab9181256d))
* **capture:** make a full evidence run reproduce the committed images ([#240](https://github.com/erclx/frameboard/issues/240)) ([77ac783](https://github.com/erclx/frameboard/commit/77ac78358cac574e35b32a39d939f5af7e2974f3))

## [0.26.0](https://github.com/erclx/frameboard/compare/v0.25.0...v0.26.0) (2026-11-04)


### Features

* **evidence:** adopt canon's gate, add drive states and capture cases ([#224](https://github.com/erclx/frameboard/issues/224)) ([843643c](https://github.com/erclx/frameboard/commit/843643c8877e33364792d9de1a1526607be54381))
* **home:** file projects into folders, filter them, and archive them ([#222](https://github.com/erclx/frameboard/issues/222)) ([dab7b95](https://github.com/erclx/frameboard/commit/dab7b95764640ad5b84790b4dcd21530f095b234))
* **overlay:** resize text, images, and video from their corners ([#232](https://github.com/erclx/frameboard/issues/232)) ([93b6e12](https://github.com/erclx/frameboard/commit/93b6e122c11b3e0e03b3da7e83ca65b279def432))
* **references:** add references sync verb to fill design folders ([#226](https://github.com/erclx/frameboard/issues/226)) ([5db912b](https://github.com/erclx/frameboard/commit/5db912bd0d77b89b3abd389e61f817b0d66a4e80))


### Bug Fixes

* **home:** keep the folder drop hint clear of the target's name ([#229](https://github.com/erclx/frameboard/issues/229)) ([32a4b37](https://github.com/erclx/frameboard/commit/32a4b371834ec8c00436ba2cb8637b6491598a79))
* **inspector:** give selection colors a key of its own beside text ([#228](https://github.com/erclx/frameboard/issues/228)) ([a6b03b1](https://github.com/erclx/frameboard/commit/a6b03b1876cef78c0eb1947d19687ce03a5e898d))
* **toast:** keep the toast stack clear of the bottom toolbar ([#231](https://github.com/erclx/frameboard/issues/231)) ([a34fc5e](https://github.com/erclx/frameboard/commit/a34fc5e1a4a40f6866609274c99df9187377aa5a))
* **tokens:** keep text steps beside a color through cn ([#230](https://github.com/erclx/frameboard/issues/230)) ([7c21a77](https://github.com/erclx/frameboard/commit/7c21a77f8708b5ac8e72d4aa09f0e63392b7c77a))

## [0.25.0](https://github.com/erclx/frameboard/compare/v0.24.0...v0.25.0) (2026-11-03)


### Features

* **board:** toggle Edit and Play on P ([#214](https://github.com/erclx/frameboard/issues/214)) ([339bf2b](https://github.com/erclx/frameboard/commit/339bf2b6c96364f8cb7d34271c77e0cd761e4f16))
* **frames:** answer byte range requests so a video can seek ([#217](https://github.com/erclx/frameboard/issues/217)) ([e6b7ce2](https://github.com/erclx/frameboard/commit/e6b7ce2db56daa73e24d7c1e98a84a3023fafb26))
* **inspector:** drop checks and cap copyable selection colors ([#215](https://github.com/erclx/frameboard/issues/215)) ([939a900](https://github.com/erclx/frameboard/commit/939a90075e1e6f3bced55d3027269d6065d306ca))
* **inspector:** replace a raw selection color with a token ([#220](https://github.com/erclx/frameboard/issues/220)) ([5e57382](https://github.com/erclx/frameboard/commit/5e57382e86d2a8831be86a3f16dc5faaef14f6de))
* **overlay:** hold a dropped outline and ghost an element off its frame ([#219](https://github.com/erclx/frameboard/issues/219)) ([8f3a54d](https://github.com/erclx/frameboard/commit/8f3a54d4ec793e92218d14a7a9bf147b024bcfe9))
* **place:** land new elements where drawn, with a Place toggle ([#221](https://github.com/erclx/frameboard/issues/221)) ([94486a8](https://github.com/erclx/frameboard/commit/94486a81ed4e31d6160c4f10fda82e444e039fbc))
* **place:** make text hug its words in the flow and when placed free ([#212](https://github.com/erclx/frameboard/issues/212)) ([a3467ae](https://github.com/erclx/frameboard/commit/a3467ae3eb6d64fd01f13a64c01229e1c1f30748))
* **show:** show several frames and keep change marks across a restart ([#216](https://github.com/erclx/frameboard/issues/216)) ([57b3500](https://github.com/erclx/frameboard/commit/57b3500b15dc14f6745b7d422da2acde0bbc3dc2))
* **web:** reshoot the launch film and README hero on the current board ([#209](https://github.com/erclx/frameboard/issues/209)) ([cb4ad3c](https://github.com/erclx/frameboard/commit/cb4ad3c8269b8cf420e0fb4f6213c6b66d4c1752))


### Bug Fixes

* **clipboard:** copy several frames each in the theme it shows ([#218](https://github.com/erclx/frameboard/issues/218)) ([ebacc83](https://github.com/erclx/frameboard/commit/ebacc833a764dfc9a75ef726e0004af96b9f32d3))
* **inspector:** let tab leave a segmented row from any button ([#213](https://github.com/erclx/frameboard/issues/213)) ([2be20e3](https://github.com/erclx/frameboard/commit/2be20e366f44df90e9b356ae0c6bdb39a17f6a58))

## [0.24.0](https://github.com/erclx/frameboard/compare/v0.23.0...v0.24.0) (2026-10-31)


### Features

* **clipboard:** copy every selected frame to the clipboard in one paste ([#203](https://github.com/erclx/frameboard/issues/203)) ([195eace](https://github.com/erclx/frameboard/commit/195eacea3b15e255d935cd1fe612a801429f632d))
* **notes:** keep a pinned note on its element through a hand edit ([#204](https://github.com/erclx/frameboard/issues/204)) ([fa1af5a](https://github.com/erclx/frameboard/commit/fa1af5a6a8b8d697df5f1539814d2fb735377bd0))
* **palette:** open on what fits and give every action a row ([#207](https://github.com/erclx/frameboard/issues/207)) ([f2e7dd4](https://github.com/erclx/frameboard/commit/f2e7dd4ce63f2b8de119e778597e5be2a4e5f5b1))


### Bug Fixes

* **plugin:** inform on a version mismatch and name a checkout rebuild ([#205](https://github.com/erclx/frameboard/issues/205)) ([9365ee5](https://github.com/erclx/frameboard/commit/9365ee5dd9c48237d81c939cde5aa8663b2ce9f2))

## [0.23.0](https://github.com/erclx/frameboard/compare/v0.22.0...v0.23.0) (2026-10-31)


### Features

* **changes:** mark every agent change seen from the toast, with undo ([#201](https://github.com/erclx/frameboard/issues/201)) ([50c32d7](https://github.com/erclx/frameboard/commit/50c32d7353433e263b8194a163553cb98b0510d2))
* **sizes:** read presets as width ranges and add social card sizes ([#199](https://github.com/erclx/frameboard/issues/199)) ([943e3b1](https://github.com/erclx/frameboard/commit/943e3b148a16bbd64fb8847abe400a38762b7a64))
* **theme:** edit the board token sheet from the Theme tab ([#200](https://github.com/erclx/frameboard/issues/200)) ([856d782](https://github.com/erclx/frameboard/commit/856d782003df0faf197759cf97e6e4d4c9de6b8c))

## [0.22.0](https://github.com/erclx/frameboard/compare/v0.21.0...v0.22.0) (2026-10-31)


### Features

* **checks:** report each rule at its own level and quiet linked sheets ([#197](https://github.com/erclx/frameboard/issues/197)) ([c5777ae](https://github.com/erclx/frameboard/commit/c5777aebd76514c0a1ecbb412ad5bc3232f0b1b4))
* **notes:** join note pins that would overlap and draw them at 24px ([#196](https://github.com/erclx/frameboard/issues/196)) ([7bc4bbc](https://github.com/erclx/frameboard/commit/7bc4bbc2e3f6cf7b2d5346d4878918d5cc8f215f))
* **plugin:** rename the skill to frameboard:draw ([#194](https://github.com/erclx/frameboard/issues/194)) ([c51f41a](https://github.com/erclx/frameboard/commit/c51f41a263e9d45fe19e7dd533e91b7c9d02dbe5))

## [0.21.0](https://github.com/erclx/frameboard/compare/v0.20.0...v0.21.0) (2026-10-31)


### Features

* **assets:** group, filter, and count files in the Assets tab ([#187](https://github.com/erclx/frameboard/issues/187)) ([69cdcf5](https://github.com/erclx/frameboard/commit/69cdcf5395d63bdad9410df7d8b614af7dfe3373))
* **avatar:** set the name notes are signed with per machine ([#186](https://github.com/erclx/frameboard/issues/186)) ([a37d8ff](https://github.com/erclx/frameboard/commit/a37d8ff2c6730653058e96611739b25b4ceb986e))
* **checks:** warn when a hand value outranks an agent rule change ([#189](https://github.com/erclx/frameboard/issues/189)) ([2607a49](https://github.com/erclx/frameboard/commit/2607a49ddb47529375c853454e757774a329e6e9))
* **inspector:** place an element free in its parent and restack it ([#192](https://github.com/erclx/frameboard/issues/192)) ([ab119c9](https://github.com/erclx/frameboard/commit/ab119c9bb50d98a2fe32d6e58c9b543ded72ebb5))
* **inspector:** set a container's flow, gap, padding, and child size ([#190](https://github.com/erclx/frameboard/issues/190)) ([8a3ad8d](https://github.com/erclx/frameboard/commit/8a3ad8d0eb23b062ffd831df6dfad9a0156bde75))
* **notes:** stack notes on one spot into a count pin with a list ([#188](https://github.com/erclx/frameboard/issues/188)) ([b725b6e](https://github.com/erclx/frameboard/commit/b725b6e516190d8e2e2b226120dabbd8976f47e1))
* **theme:** edit a token in place on the Theme tab ([#191](https://github.com/erclx/frameboard/issues/191)) ([a9c2a31](https://github.com/erclx/frameboard/commit/a9c2a31380ac1b2d46b74cd5b0d62ab0923ec6c5))

## [0.20.0](https://github.com/erclx/frameboard/compare/v0.19.0...v0.20.0) (2026-10-28)


### Features

* **board:** group frames into named sections on a page ([#182](https://github.com/erclx/frameboard/issues/182)) ([2279143](https://github.com/erclx/frameboard/commit/227914352a7d2fd5978ef0e97e54a8062ac57cca))
* **inspector:** add justify, Type details, and a caption type step ([#178](https://github.com/erclx/frameboard/issues/178)) ([f032216](https://github.com/erclx/frameboard/commit/f032216619f617db379d3b23926860ad45fd50ee))
* **inspector:** export a selected frame as a PNG at 1x to 3x ([#179](https://github.com/erclx/frameboard/issues/179)) ([00deca9](https://github.com/erclx/frameboard/commit/00deca93cc8a95972d58fb7303301cd264292ab6))
* **inspector:** resize a selected frame from a size menu ([#177](https://github.com/erclx/frameboard/issues/177)) ([ca00488](https://github.com/erclx/frameboard/commit/ca004887c72afe2f53fd41ce9359e030654445c8))
* **inspector:** rotate and flip an element by hand ([#181](https://github.com/erclx/frameboard/issues/181)) ([e801c25](https://github.com/erclx/frameboard/commit/e801c25165e82cc384dd36857a43bb653d8884c1))
* **place:** place an image or video from assets into a frame ([#176](https://github.com/erclx/frameboard/issues/176)) ([f33e686](https://github.com/erclx/frameboard/commit/f33e6869cf863dab9110e27dcf4f8d2d2dfff891))
* **tooling:** start a source board behind vite in bun run dev ([#175](https://github.com/erclx/frameboard/issues/175)) ([4ca5d2e](https://github.com/erclx/frameboard/commit/4ca5d2e453a83f9943c6fdd384bc2cb5cece148f))

## [0.19.0](https://github.com/erclx/frameboard/compare/v0.18.0...v0.19.0) (2026-10-28)


### Features

* **agent:** teach the skill selection, inspect, and device sizes ([#167](https://github.com/erclx/frameboard/issues/167)) ([a2d3e4c](https://github.com/erclx/frameboard/commit/a2d3e4ca0870afc06b133e4f7bd39fc342f8dd38))
* **canvas:** move note pins with their frame during a resize ([#170](https://github.com/erclx/frameboard/issues/170)) ([ba32057](https://github.com/erclx/frameboard/commit/ba32057b87ab3f30d4f6bc78ed466a65699f00fc))
* **canvas:** open no rename on frame add and hug the rename field ([#172](https://github.com/erclx/frameboard/issues/172)) ([9504ff2](https://github.com/erclx/frameboard/commit/9504ff29f7ba471483d024ef4e88c8f11e950557))
* **inspector:** show a token chip only for a token sheet's names ([#169](https://github.com/erclx/frameboard/issues/169)) ([b576eb5](https://github.com/erclx/frameboard/commit/b576eb5acb2980f6c2271464d62a7ae8c52fcf55))
* **pages:** grow the pages list to fit a new page from a four-row start ([#171](https://github.com/erclx/frameboard/issues/171)) ([76b9e10](https://github.com/erclx/frameboard/commit/76b9e1017f50058c4a561ce00c878cb121f7b008))


### Bug Fixes

* **guide:** draw the agent step radio ring in muted-foreground ([#168](https://github.com/erclx/frameboard/issues/168)) ([a272214](https://github.com/erclx/frameboard/commit/a272214366242d3024a7aaf9821853d19050a39d))

## [0.18.0](https://github.com/erclx/frameboard/compare/v0.17.0...v0.18.0) (2026-10-27)


### Features

* **access:** mint a fresh edit link per open on preview servers ([#163](https://github.com/erclx/frameboard/issues/163)) ([828c75f](https://github.com/erclx/frameboard/commit/828c75fb2578714d4706042ef1090410287bf412))
* **canvas:** shift note pins with their frame during a drag ([#159](https://github.com/erclx/frameboard/issues/159)) ([a2c6ebd](https://github.com/erclx/frameboard/commit/a2c6ebdcadf043ef42f884ba36f6c4012244ea10))


### Bug Fixes

* **chrome:** lift quiet captions and chevrons past the faint token ([#162](https://github.com/erclx/frameboard/issues/162)) ([a241ad6](https://github.com/erclx/frameboard/commit/a241ad662a3282634139cc5b1ee7a3dc4045b322))

## [0.17.0](https://github.com/erclx/frameboard/compare/v0.16.0...v0.17.0) (2026-10-27)


### Features

* **canvas:** resize a placed shape by dragging its corner marks ([#152](https://github.com/erclx/frameboard/issues/152)) ([c5745bf](https://github.com/erclx/frameboard/commit/c5745bf4ef191c4560aaf5e31a891a0d792f8441))
* **layers:** reorder an element among its siblings by row drag and key ([#155](https://github.com/erclx/frameboard/issues/155)) ([ce4d3ee](https://github.com/erclx/frameboard/commit/ce4d3ee3d27c1fd8e16b60543afa52fbf850ed5d))
* **live:** keep a frame's flip, unseen mark, and selection on rename ([#153](https://github.com/erclx/frameboard/issues/153)) ([64dcc1f](https://github.com/erclx/frameboard/commit/64dcc1f7fbf24c291a7b3f037d2bb293210b6a27))
* **tooling:** queue heavy test runs on a machine-wide lock ([#158](https://github.com/erclx/frameboard/issues/158)) ([ed88ddd](https://github.com/erclx/frameboard/commit/ed88ddd4ff232cc36af57a957c3c6dfe74316d9c))


### Bug Fixes

* **inspector:** keep the checked weight number clear of its check ([#161](https://github.com/erclx/frameboard/issues/161)) ([eea4f5f](https://github.com/erclx/frameboard/commit/eea4f5f9771e2f03e891674082f71c77ff62f983))
* **web:** lift landing text to 4.5:1 contrast in light and dark ([#156](https://github.com/erclx/frameboard/issues/156)) ([c148ccb](https://github.com/erclx/frameboard/commit/c148ccb9c24f9bd91c7595b684360be6b78ba68b))


### Performance Improvements

* **faces:** copy only the woff2 files a sheet references ([#151](https://github.com/erclx/frameboard/issues/151)) ([21fe020](https://github.com/erclx/frameboard/commit/21fe0204e1221705c55d0a1d92182e7a166e6165))

## [0.16.0](https://github.com/erclx/frameboard/compare/v0.15.0...v0.16.0) (2026-10-27)


### Features

* **canvas:** match label rename, reveal, and drag to a Figma user ([#149](https://github.com/erclx/frameboard/issues/149)) ([8672b8d](https://github.com/erclx/frameboard/commit/8672b8d0d36353154846b54e1bc4aa749bb81b54))
* **faces:** serve Inter and Source Serif 4 beside Geist ([#148](https://github.com/erclx/frameboard/issues/148)) ([191d8a8](https://github.com/erclx/frameboard/commit/191d8a82133c981366faf5d5b862cb8a4242a396))
* **inspector:** pick font family and named weight in typography ([#144](https://github.com/erclx/frameboard/issues/144)) ([2d9295b](https://github.com/erclx/frameboard/commit/2d9295be4419a37bbd235dc3e2e6afca9a510082))
* **live:** keep frame flips, unseen marks, and selection on a rename ([#141](https://github.com/erclx/frameboard/issues/141)) ([fb363f8](https://github.com/erclx/frameboard/commit/fb363f85d6bf77635c6cf6959ebb8cbe97750e60))


### Bug Fixes

* **history:** select the frame when an undo removes the selected element ([#146](https://github.com/erclx/frameboard/issues/146)) ([fcf8014](https://github.com/erclx/frameboard/commit/fcf80140c30fdc150aa59237f22da40e014e8026))
* **kit:** stop the tooltip fade and zoom under reduced motion ([#147](https://github.com/erclx/frameboard/issues/147)) ([00acfd2](https://github.com/erclx/frameboard/commit/00acfd205fa68218048a400e676517e75a9e4a04))
* **live:** measure every hugging frame placed or rewritten mid-measure ([#142](https://github.com/erclx/frameboard/issues/142)) ([889c86d](https://github.com/erclx/frameboard/commit/889c86d3172d8206b524248ed362c22a9ce6041b))
* **notes:** start a note card below the View only pill ([#143](https://github.com/erclx/frameboard/issues/143)) ([ff46f24](https://github.com/erclx/frameboard/commit/ff46f245b28bc624699481a40a5dc13c8c72ed15))

## [0.15.0](https://github.com/erclx/frameboard/compare/v0.14.0...v0.15.0) (2026-10-27)


### Features

* **board:** add device frame sizes and draw a frame by a drag ([#135](https://github.com/erclx/frameboard/issues/135)) ([7a7f69a](https://github.com/erclx/frameboard/commit/7a7f69a26db1cd9462101bd25db8a4221b59e2b2))
* **web:** add the landing page and deploy it to Cloudflare Pages ([#139](https://github.com/erclx/frameboard/issues/139)) ([419c193](https://github.com/erclx/frameboard/commit/419c193d958fc245dd69b7f542430db78c4e3501))


### Bug Fixes

* **checks:** count text running past its block as clipped ([#137](https://github.com/erclx/frameboard/issues/137)) ([82c365e](https://github.com/erclx/frameboard/commit/82c365ef853f80a49b5a0478a5e42ce2f3c19a41))
* **live:** measure and slot a frame written first and placed after ([#134](https://github.com/erclx/frameboard/issues/134)) ([3cd8a3b](https://github.com/erclx/frameboard/commit/3cd8a3b8f0bb151fdfaad8b4e72f1eac99f63713))

## [0.14.0](https://github.com/erclx/frameboard/compare/v0.13.0...v0.14.0) (2026-10-26)


### Features

* **board:** delete elements by hand and fix nine hand tool faults ([#131](https://github.com/erclx/frameboard/issues/131)) ([1b3edeb](https://github.com/erclx/frameboard/commit/1b3edeb00c2c1f0b2dda4115d21263abda04b274))
* **board:** keep frames live through page and project renames ([#128](https://github.com/erclx/frameboard/issues/128)) ([2bbc9f7](https://github.com/erclx/frameboard/commit/2bbc9f721ceec7ad086dd499daf38a376aa35616))
* **canvas:** move a placed element and size a shape by a drag ([#130](https://github.com/erclx/frameboard/issues/130)) ([6cf1521](https://github.com/erclx/frameboard/commit/6cf1521008f7151ed0054b7b353048ad47fd8535))
* **inspector:** add frame fill, line height, and letter spacing ([#127](https://github.com/erclx/frameboard/issues/127)) ([948184b](https://github.com/erclx/frameboard/commit/948184b9d7e257e1244ecdea9bf168c17a74144d))
* **notes:** let a note carry a pasted or dropped image ([#129](https://github.com/erclx/frameboard/issues/129)) ([f550ef7](https://github.com/erclx/frameboard/commit/f550ef7769efb7f8beb44ad67cd42957e116acc2))
* **notes:** scroll a long note thread inside the canvas ([#125](https://github.com/erclx/frameboard/issues/125)) ([92c0e6f](https://github.com/erclx/frameboard/commit/92c0e6f1f58c8dc40f3a20dcbec557e89690ea5d))
* **notes:** start a session from a sent note when nobody listens ([#122](https://github.com/erclx/frameboard/issues/122)) ([64deff8](https://github.com/erclx/frameboard/commit/64deff8a819ac0293e31acffdff68dd187564189))


### Bug Fixes

* **palette:** widen the home shortcuts column and keep rows on one line ([#120](https://github.com/erclx/frameboard/issues/120)) ([3743d69](https://github.com/erclx/frameboard/commit/3743d694a0cbdcff139f6e433c28bcb86b131843))

## [0.13.0](https://github.com/erclx/frameboard/compare/v0.12.0...v0.13.0) (2026-10-26)


### Features

* **board:** draw Layers glyphs by layout and lead the Hide UI pill home ([#114](https://github.com/erclx/frameboard/issues/114)) ([40752bd](https://github.com/erclx/frameboard/commit/40752bdc36735f394d7bc43069a09f31d632d7e9))
* **canvas:** fit an empty page's first frames the moment they arrive ([#113](https://github.com/erclx/frameboard/issues/113)) ([808f30c](https://github.com/erclx/frameboard/commit/808f30cd0210e4e8e06319b8196e9500dfb2f0b5))
* **guide:** open a new board on its guide and let Back re-pick the look ([#111](https://github.com/erclx/frameboard/issues/111)) ([3c096ff](https://github.com/erclx/frameboard/commit/3c096ff5c5c10553231ca95173aaf6d1df1af132))
* **inspector:** relabel element fields and widen their scrub targets ([#116](https://github.com/erclx/frameboard/issues/116)) ([39cf1ab](https://github.com/erclx/frameboard/commit/39cf1ab0b45eea0a0d8e0248b13a0eed832516cb))


### Bug Fixes

* **board:** widen the shapes caret to a 24px target ([#110](https://github.com/erclx/frameboard/issues/110)) ([f47ae5f](https://github.com/erclx/frameboard/commit/f47ae5f190e9b019fe129390a58adf24ac689561))
* **server:** hold the hug and lock tests under load ([#112](https://github.com/erclx/frameboard/issues/112)) ([fdc520d](https://github.com/erclx/frameboard/commit/fdc520d40b71b570e9afae04bccf37eb9a1653db))
* **styles:** lift the dark claim to #e8b4ff for 4.5:1 on its tint ([#117](https://github.com/erclx/frameboard/issues/117)) ([0e13a6a](https://github.com/erclx/frameboard/commit/0e13a6a7e682aa511f4d2806c964d78825ddf975))

## [0.12.0](https://github.com/erclx/frameboard/compare/v0.11.0...v0.12.0) (2026-10-25)


### Features

* **board:** answer the keys and clicks a design-tool user reaches for ([#106](https://github.com/erclx/frameboard/issues/106)) ([17504a1](https://github.com/erclx/frameboard/commit/17504a199352a63ef16aef1944f23a2223e975fb))
* **board:** place text and shapes into a frame and edit text in place ([#109](https://github.com/erclx/frameboard/issues/109)) ([fcbe55f](https://github.com/erclx/frameboard/commit/fcbe55f71b0e26a51d3696787043f5bea9600599))
* **board:** polish the palette, previews, swatches, Play, and home sort ([#107](https://github.com/erclx/frameboard/issues/107)) ([28d0019](https://github.com/erclx/frameboard/commit/28d0019455ca17fef3df98a485d321e7f524fd74))
* **canvas:** ease a wheel notch's pan and keep a touchpad one to one ([#102](https://github.com/erclx/frameboard/issues/102)) ([d4834c0](https://github.com/erclx/frameboard/commit/d4834c0cb6e922739ef919725dd1b9e48c3a20e1))
* **checks:** report HTML and CSS a browser recovers from silently ([#108](https://github.com/erclx/frameboard/issues/108)) ([dfa38f2](https://github.com/erclx/frameboard/commit/dfa38f222bec67aec0a4ea73fe9dc8e0c7b76d73))
* **edit:** land a queued hand edit past an agent's write ([#104](https://github.com/erclx/frameboard/issues/104)) ([ab5eb5c](https://github.com/erclx/frameboard/commit/ab5eb5cb3e9724670e0ac0673e91da40e6423a2d))


### Bug Fixes

* **board:** correct what an agent and the developer read while it works ([#101](https://github.com/erclx/frameboard/issues/101)) ([d257192](https://github.com/erclx/frameboard/commit/d257192672f2f59a662913c3ef1792b668d9648b))
* **board:** keep a gap under the Pages header, lift empty lines ([#103](https://github.com/erclx/frameboard/issues/103)) ([72ffb4f](https://github.com/erclx/frameboard/commit/72ffb4f18470c67c6afc1dc8ab09254a3f959ae4))

## [0.11.0](https://github.com/erclx/frameboard/compare/v0.10.0...v0.11.0) (2026-10-25)


### Features

* **board:** finish the chrome around frames and their labels ([#93](https://github.com/erclx/frameboard/issues/93)) ([53776e2](https://github.com/erclx/frameboard/commit/53776e2b6094149a912d03e0f15e4dd4b9fa5ac1))
* **board:** guide a new board's first page to its first frame ([#98](https://github.com/erclx/frameboard/issues/98)) ([7af4115](https://github.com/erclx/frameboard/commit/7af411553da0f086672b2d9198a5c47203cc50d4))
* **board:** preview a frame at another width without writing its box ([#97](https://github.com/erclx/frameboard/issues/97)) ([7f0bebb](https://github.com/erclx/frameboard/commit/7f0bebbc732a7f269f4e62e3c6c40acd425bb90a))
* **changes:** offer a shown frame rather than jump a busy board ([#96](https://github.com/erclx/frameboard/issues/96)) ([db53c5e](https://github.com/erclx/frameboard/commit/db53c5ef87c1f952727ccf8e83aa1beaf906d87f))
* **home:** sort projects and pin favorites above the rest ([#99](https://github.com/erclx/frameboard/issues/99)) ([3d0a423](https://github.com/erclx/frameboard/commit/3d0a42312268ce4f278c0aa97d6051676ef38624))

## [0.10.0](https://github.com/erclx/frameboard/compare/v0.9.0...v0.10.0) (2026-10-25)


### Features

* **changes:** compare a changed frame with its version before ([#89](https://github.com/erclx/frameboard/issues/89)) ([4c4d9c8](https://github.com/erclx/frameboard/commit/4c4d9c8194a0c7ab890caf48ea95a03a77a64220))
* **cli:** print an edit link from bun run preview ([#90](https://github.com/erclx/frameboard/issues/90)) ([4038b5f](https://github.com/erclx/frameboard/commit/4038b5f295eac4dd96320e114c140789833b0600))
* **cli:** refuse serve when the client is not built ([#88](https://github.com/erclx/frameboard/issues/88)) ([0186c00](https://github.com/erclx/frameboard/commit/0186c00f90e5130344fdf00a90ba49d5ca44ee5a))

## [0.9.0](https://github.com/erclx/frameboard/compare/v0.8.0...v0.9.0) (2026-10-25)


### Features

* **board:** add a single-key switch and move around by keyboard ([#84](https://github.com/erclx/frameboard/issues/84)) ([e6d6f09](https://github.com/erclx/frameboard/commit/e6d6f09ee797b70268cf2958a3cb4e224b47aec2))
* **board:** hug frames to their content and open their findings ([#85](https://github.com/erclx/frameboard/issues/85)) ([11c6b6a](https://github.com/erclx/frameboard/commit/11c6b6a57066dc32d80c9db87f1d7a8e30d2acd0))
* **inspector:** rebuild the hand controls around a color picker ([#82](https://github.com/erclx/frameboard/issues/82)) ([3813111](https://github.com/erclx/frameboard/commit/38131111045ac0bbd898916d9ec509e30e949a07))

## [0.8.0](https://github.com/erclx/frameboard/compare/v0.7.0...v0.8.0) (2026-10-25)


### Features

* **access:** start boards where serve runs and add a writing-tab verb ([#77](https://github.com/erclx/frameboard/issues/77)) ([4360528](https://github.com/erclx/frameboard/commit/4360528b7515e488b43751a689505940a4dc0929))
* **undo:** undo a hand edit by its element, not its whole file ([#79](https://github.com/erclx/frameboard/issues/79)) ([9482735](https://github.com/erclx/frameboard/commit/9482735b4f173ae11dabff8fbda25f4b10360634))


### Bug Fixes

* **actions:** run board keys while a toast has focus ([#76](https://github.com/erclx/frameboard/issues/76)) ([36c800e](https://github.com/erclx/frameboard/commit/36c800e711e95f6c907e9012b0dd64eb0671495d))
* **cli:** load bundled faces when the CLI runs from source ([#81](https://github.com/erclx/frameboard/issues/81)) ([188ad99](https://github.com/erclx/frameboard/commit/188ad99818e06d9482e0c1532a16765dd6efe0e9))

## [0.7.0](https://github.com/erclx/frameboard/compare/v0.6.0...v0.7.0) (2026-10-25)


### Features

* **design-sync:** move the design references onto a frameboard board ([#73](https://github.com/erclx/frameboard/issues/73)) ([4df6b4f](https://github.com/erclx/frameboard/commit/4df6b4ff782deefbcc42a4f75fb172c7fe3a9a46))
* **labels:** declare the pull request label map ([#68](https://github.com/erclx/frameboard/issues/68)) ([f460b17](https://github.com/erclx/frameboard/commit/f460b17c3acaa3d9cb1c5adfc38e9e90677a68de))


### Bug Fixes

* **inspector:** ignore a browser undo reaching an unfocused field ([#74](https://github.com/erclx/frameboard/issues/74)) ([87b6bb2](https://github.com/erclx/frameboard/commit/87b6bb20950fd23c77d56daa2bf5dfac203840ce))

## [0.6.0](https://github.com/erclx/frameboard/compare/v0.5.0...v0.6.0) (2026-10-20)


### Features

* **follow:** pan the board to each frame a followed agent works on ([#58](https://github.com/erclx/frameboard/issues/58)) ([017a93a](https://github.com/erclx/frameboard/commit/017a93ad1fb74a15b47077b460ced871e79e6bfc))
* **home:** show frame captures as project thumbnails ([#59](https://github.com/erclx/frameboard/issues/59)) ([2a1e259](https://github.com/erclx/frameboard/commit/2a1e259e5da8bc4ddedb166ada4b79dc0cb77ea7))
* **menus:** open right-click menus on the board, with copy toasts ([#62](https://github.com/erclx/frameboard/issues/62)) ([71ca209](https://github.com/erclx/frameboard/commit/71ca2094a4517d281e79da18849221c95697e097))

## [0.5.0](https://github.com/erclx/frameboard/compare/v0.4.0...v0.5.0) (2026-10-20)


### Features

* **claims:** hold a hand edit on a claimed frame until the claim ends ([#51](https://github.com/erclx/frameboard/issues/51)) ([10c10da](https://github.com/erclx/frameboard/commit/10c10dae9dfac694b09d11244545cb1bf3cac3b6))
* **find:** find frames, elements, and copy across a project on Cmd+F ([#50](https://github.com/erclx/frameboard/issues/50)) ([15bf41e](https://github.com/erclx/frameboard/commit/15bf41e3e6b9f8c03980ac7bdec1216251dac2eb))


### Bug Fixes

* **claims:** dock waiting cards above the toolbar's row ([#57](https://github.com/erclx/frameboard/issues/57)) ([ecf21c4](https://github.com/erclx/frameboard/commit/ecf21c4c3cb95e40462b7c8cf978ae5548b75363))
* **fit:** skip content a cropping ancestor hides when sizing a frame ([#53](https://github.com/erclx/frameboard/issues/53)) ([e51149c](https://github.com/erclx/frameboard/commit/e51149c1a3dcec87766106e2d600f12afbccd281))
* **palette:** stop the enabled-action test racing the dialog fade ([#54](https://github.com/erclx/frameboard/issues/54)) ([e5d9b00](https://github.com/erclx/frameboard/commit/e5d9b00a80bc0fd095a4c959afe5c6e54e67325c))
* **test:** give browser tests budgets for a loaded machine ([#56](https://github.com/erclx/frameboard/issues/56)) ([1eecf92](https://github.com/erclx/frameboard/commit/1eecf921b6be980e01e9ddb0934baec5739ae745))

## [0.4.0](https://github.com/erclx/frameboard/compare/v0.3.0...v0.4.0) (2026-10-19)


### Features

* **board:** add frame layers actions, the Frame tool, and a clipboard ([#43](https://github.com/erclx/frameboard/issues/43)) ([ba57236](https://github.com/erclx/frameboard/commit/ba572366ed7f53e470c80845bda4bf38cd98c94f))
* **board:** mark the frames an agent changed until the developer looks ([#48](https://github.com/erclx/frameboard/issues/48)) ([ceec8bd](https://github.com/erclx/frameboard/commit/ceec8bdf9c833f8efb822b525855ccaef97831be))
* **claims:** claim frames with editing and draw the claims on the board ([#44](https://github.com/erclx/frameboard/issues/44)) ([c3d77a6](https://github.com/erclx/frameboard/commit/c3d77a62e2aa11a5807903cb475b18117eeeb540))
* **home:** add, rename, duplicate, and delete projects from home ([#47](https://github.com/erclx/frameboard/issues/47)) ([21363c1](https://github.com/erclx/frameboard/commit/21363c128421798b3cdac2ab28272dc20bef3f96))
* **inspector:** edit a selected element's look and text by hand ([#46](https://github.com/erclx/frameboard/issues/46)) ([157bcea](https://github.com/erclx/frameboard/commit/157bcea7ccf5e591efb2b269c346c31a241c1967))

## [0.3.0](https://github.com/erclx/frameboard/compare/v0.2.0...v0.3.0) (2026-10-19)


### Features

* **board:** select and walk elements inside a frame, and report them ([#37](https://github.com/erclx/frameboard/issues/37)) ([cd9ee7a](https://github.com/erclx/frameboard/commit/cd9ee7a68ce4f1daf83ddecc720d904c00bff7d3))
* **board:** undo hand changes and add, rename, reorder, delete pages ([#38](https://github.com/erclx/frameboard/issues/38)) ([998c525](https://github.com/erclx/frameboard/commit/998c525c279b692154257b3bcb382fb58e2f21df))
* **checks:** report clipping, scrollbars, viewport, and font size ([#40](https://github.com/erclx/frameboard/issues/40)) ([7d2f9a1](https://github.com/erclx/frameboard/commit/7d2f9a1cceea42bf6c1e23d8c46e40c42ddb1d4e))
* **palette:** add the command palette and keyboard shortcuts sheet ([#35](https://github.com/erclx/frameboard/issues/35)) ([7d73284](https://github.com/erclx/frameboard/commit/7d732843599a28a06994b248214482cb7688dec3))


### Bug Fixes

* **test:** repair the canvas perf and watch tests ([#34](https://github.com/erclx/frameboard/issues/34)) ([00021ab](https://github.com/erclx/frameboard/commit/00021abb616195c465defe518bc33fae1d4a7d21))

## [0.2.0](https://github.com/erclx/frameboard/compare/v0.1.0...v0.2.0) (2026-10-19)


### Features

* **assets:** add the Assets tab to list, drop, and copy asset paths ([#33](https://github.com/erclx/frameboard/issues/33)) ([6fac8f9](https://github.com/erclx/frameboard/commit/6fac8f9c214d34e7d38cab981fd4527d9e1b6702))
* **board:** select, move, resize, snap, and arrange frames by hand ([#32](https://github.com/erclx/frameboard/issues/32)) ([8c8141b](https://github.com/erclx/frameboard/commit/8c8141bf5518c976b933cd5c5a37983924647f9f))
* **capture:** add inspect to read frame elements by edit index ([#29](https://github.com/erclx/frameboard/issues/29)) ([97fcde0](https://github.com/erclx/frameboard/commit/97fcde00469dbe9af73b0a05aca60a4f9e858b90))
* **capture:** capture frames and pages in either theme, and fit frames ([#25](https://github.com/erclx/frameboard/issues/25)) ([2f34248](https://github.com/erclx/frameboard/commit/2f3424860bc11ee75f09c103a07cfd73ca4c79aa))
* **notes:** pin notes and send them to a listening agent session ([#31](https://github.com/erclx/frameboard/issues/31)) ([92ee318](https://github.com/erclx/frameboard/commit/92ee318d627190611994fac6f0cdc09e2f6e150a))
* **server:** lock board writes to the tab serve opens ([#23](https://github.com/erclx/frameboard/issues/23)) ([dcbfc76](https://github.com/erclx/frameboard/commit/dcbfc76aa56ae7eaa313e48a1c75427238d071e7))
* **theme:** give frames shared tokens, faces, and light and dark ([#27](https://github.com/erclx/frameboard/issues/27)) ([fa8e77d](https://github.com/erclx/frameboard/commit/fa8e77dd78699f0e47e261b3a6d0b50c444e3e31))


### Bug Fixes

* **capture:** let a frame that declares no font capture on Linux ([#30](https://github.com/erclx/frameboard/issues/30)) ([966d885](https://github.com/erclx/frameboard/commit/966d8857ea93de289755761ef5bfb404ec2cf780))

## [0.1.0](https://github.com/erclx/frameboard/compare/v0.0.1...v0.1.0) (2026-10-18)


### Features

* **board:** add the board folder model and the structure verbs ([#6](https://github.com/erclx/frameboard/issues/6)) ([ab1153b](https://github.com/erclx/frameboard/commit/ab1153bf866cfc24b290e872f4e89297a566dcce))
* **board:** add the board shell, its action registry, and the home view ([#14](https://github.com/erclx/frameboard/issues/14)) ([47d4577](https://github.com/erclx/frameboard/commit/47d45778ba008ed78bf6b2be065614ac874a800b))
* **board:** watch frames appear and reload live on a pannable canvas ([#9](https://github.com/erclx/frameboard/issues/9)) ([d609955](https://github.com/erclx/frameboard/commit/d6099556c1a8ec956a2c97d83303706fac47146b))
* **check:** hand content check findings back to the agent and the board ([#10](https://github.com/erclx/frameboard/issues/10)) ([22a0d69](https://github.com/erclx/frameboard/commit/22a0d69ae407b99587c8839638cefd6c59cb1187))
* **design:** add tracked design references and the sync command ([#12](https://github.com/erclx/frameboard/issues/12)) ([d1026ea](https://github.com/erclx/frameboard/commit/d1026eaa6b3e61e6785ba3a95398b94f452bd569))
* **edit:** splice frame edits at parse5 source offsets ([#7](https://github.com/erclx/frameboard/issues/7)) ([dac8f33](https://github.com/erclx/frameboard/commit/dac8f3368945bd01035527113e6281f5418b97c2))

## 0.0.1 (2026-10-15)


### Features

* **repo:** add the open-source files, plugin, and requirements ([#2](https://github.com/erclx/frameboard/issues/2)) ([1431c2c](https://github.com/erclx/frameboard/commit/1431c2c410f30919ef9ecea53b537901ce1aecfc))
* **theme:** carry the picked chrome look into tokens and icons ([#4](https://github.com/erclx/frameboard/issues/4)) ([d6c4fb6](https://github.com/erclx/frameboard/commit/d6c4fb69fabac16571f5b1ea89a7cb480f6728e7))
