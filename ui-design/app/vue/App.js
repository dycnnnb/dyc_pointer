import { withModifiers as _withModifiers, createElementVNode as _createElementVNode, createTextVNode as _createTextVNode, withCtx as _withCtx, createVNode as _createVNode, unref as _unref, renderList as _renderList, Fragment as _Fragment, openBlock as _openBlock, createElementBlock as _createElementBlock, toDisplayString as _toDisplayString, createCommentVNode as _createCommentVNode, isRef as _isRef, vModelText as _vModelText, withDirectives as _withDirectives, vModelRadio as _vModelRadio, createBlock as _createBlock, Transition as _Transition, normalizeClass as _normalizeClass, TransitionGroup as _TransitionGroup, vModelSelect as _vModelSelect } from "/vue/runtime.js"

const _hoisted_1 = {
  class: "rail",
  id: "rail",
  "aria-label": "主导航"
}
const _hoisted_2 = { class: "rail-head" }
const _hoisted_3 = { class: "navigation" }
const _hoisted_4 = ["href", "data-view", "aria-current"]
const _hoisted_5 = ["data-icon"]
const _hoisted_6 = {
  key: 0,
  id: "draft-count",
  class: "count"
}
const _hoisted_7 = { class: "rail-footer" }
const _hoisted_8 = {
  href: "#status",
  class: "rail-link"
}
const _hoisted_9 = ["hidden"]
const _hoisted_10 = { class: "surface" }
const _hoisted_11 = { class: "topbar" }
const _hoisted_12 = { class: "bar-label" }
const _hoisted_13 = ["aria-expanded"]
const _hoisted_14 = { id: "page-label" }
const _hoisted_15 = { class: "top-tools" }
const _hoisted_16 = ["data-state"]
const _hoisted_17 = { id: "connection-label" }
const _hoisted_18 = {
  key: "workspace",
  id: "view-workspace",
  class: "view workspace-view",
  "aria-labelledby": "workspace-title"
}
const _hoisted_19 = { class: "work-canvas" }
const _hoisted_20 = { class: "content workspace-content" }
const _hoisted_21 = { class: "composer-bar" }
const _hoisted_22 = { class: "mode-control" }
const _hoisted_23 = ["value"]
const _hoisted_24 = ["data-icon"]
const _hoisted_25 = { class: "composer-status" }
const _hoisted_26 = {
  id: "prompt-count",
  "aria-hidden": "true"
}
const _hoisted_27 = {
  class: "examples",
  "aria-labelledby": "examples-title"
}
const _hoisted_28 = { class: "examples-grid" }
const _hoisted_29 = ["onClick"]
const _hoisted_30 = ["data-icon"]
const _hoisted_31 = {
  key: "drafts",
  id: "view-drafts",
  class: "view content inner-view",
  "aria-labelledby": "drafts-title"
}
const _hoisted_32 = { class: "view-heading" }
const _hoisted_33 = ["onClick"]
const _hoisted_34 = ["onClick"]
const _hoisted_35 = {
  key: 0,
  id: "draft-empty",
  class: "empty"
}
const _hoisted_36 = {
  key: "status",
  id: "view-status",
  class: "view content inner-view",
  "aria-labelledby": "status-title"
}
const _hoisted_37 = { class: "view-heading" }
const _hoisted_38 = { class: "status-actions" }
const _hoisted_39 = ["disabled"]
const _hoisted_40 = {
  id: "capabilities",
  class: "capabilities"
}
const _hoisted_41 = ["data-flag"]
const _hoisted_42 = {
  key: 0,
  class: "status-section",
  "aria-label": "全量联调"
}
const _hoisted_43 = ["data-flag"]
const _hoisted_44 = {
  class: "status-section",
  "aria-labelledby": "guard-title"
}
const _hoisted_45 = {
  id: "limits",
  class: "limits"
}
const _hoisted_46 = {
  class: "status-section",
  "aria-labelledby": "assets-title"
}
const _hoisted_47 = { class: "section-head" }
const _hoisted_48 = { class: "status-actions" }
const _hoisted_49 = ["disabled"]
const _hoisted_50 = {
  class: "muted",
  id: "asset-note",
  "aria-live": "polite"
}
const _hoisted_51 = {
  class: "list",
  id: "asset-list"
}
const _hoisted_52 = ["data-flag"]
const _hoisted_53 = ["open"]
const _hoisted_54 = { class: "diagnostics-body" }
const _hoisted_55 = {
  key: 0,
  id: "task-result-group"
}
const _hoisted_56 = {
  class: "list",
  id: "task-log"
}
const _hoisted_57 = ["max", "disabled"]
const _hoisted_58 = {
  class: "muted",
  id: "diagnostic-result",
  "aria-live": "polite"
}
const _hoisted_59 = {
  class: "list",
  id: "diagnostic-list"
}
const _hoisted_60 = {
  key: 0,
  id: "notification",
  class: "notification glass",
  role: "status"
}

import {computed, nextTick, onBeforeUnmount, onMounted, ref} from "/vue/runtime.js";
import RealismButton from "./RealismButton.js";
import TraceResult from "./TraceResult.js";
import {assetNames, elapsed, examples, explain, modes, stateNames, views} from "./labels.js";
import {useAnywhere} from "./useAnywhere.js";


export default {
  __name: 'App',
  setup(__props) {

const {
  drafts, prompt, mode, editing, notice, canSave, edit, saveDraft, removeDraft,
  backend, refreshing, statusAsked, active, online, canRun, maxRuns, assetResult, assetNote,
  diagnosticResult, diagnosticNote, taskResult, taskNote, suite,
  refresh, checkAssets, diagnose, runTask, checkAll,
} = useAnywhere();

const view = ref("workspace");
const openNav = ref(false);
const provider = ref("gguf");
const runs = ref(1);
const diagnosticOpen = ref(false);
const taskGroup = ref(false);
const textarea = ref(null);
const main = ref(null);
const navClose = ref(null);
const navOpen = ref(null);
const taskMessage = ref(null);
const newDraft = ref(null);
let requestedFocus = "";
const formatter = new Intl.DateTimeFormat("zh-CN", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"});

const connectionLabel = computed(() => online.value ? "本机后端已连接" : statusAsked.value ? "后端未连接" : "正在连接");
const capabilityRows = computed(() => [
  ["本机后端", online.value ? (backend.value.busy ? "处理中" : "已连接") : statusAsked.value ? "未连接" : "连接中", online.value],
  ["模型推理", backend.value?.real_inference_available ? "可用" : "未接入", backend.value?.real_inference_available],
  ["桌面执行", backend.value?.desktop_available ? "可用" : "未接入", backend.value?.desktop_available],
  ["模拟诊断", backend.value?.simulation_available ? "可用" : "不可用", backend.value?.simulation_available],
]);
const guardRows = computed(() => [
  ["并发上限", online.value ? "1 项" : "—"],
  ["诊断运行上限", backend.value ? `${maxRuns.value} 次` : "—"],
  ["后端时限", backend.value ? `${backend.value.limits.timeout_seconds} 秒` : "—"],
  ["自动重试", online.value ? "关闭" : "—"],
]);

function syncRoute() {
  const hash = location.hash.slice(1);
  view.value = Object.hasOwn(views, hash) ? hash : "workspace";
  document.title = `Anywhere · ${views[view.value]}`;
  openNav.value = false;
}

function afterEnter() {
  if (requestedFocus === "composer" && textarea.value) {
    textarea.value.focus();
    requestedFocus = "";
  }
  if (requestedFocus === "result" && taskMessage.value) {
    taskMessage.value.focus();
    requestedFocus = "";
  }
}

function navigate(target, focus) {
  requestedFocus = focus;
  if (target === view.value) {
    openNav.value = false;
    nextTick(afterEnter);
    return;
  }
  location.hash = target;
  syncRoute();
}

function openComposer(entry = null) {
  if (edit(entry)) navigate("workspace", "composer");
}

function remove(id) {
  if (removeDraft(id)) nextTick(() => newDraft.value?.focus());
}

function changeNav(open, restore = false) {
  openNav.value = open;
  nextTick(() => {
    if (open) navClose.value?.focus();
    else if (restore) navOpen.value?.focus();
  });
}

function closeOnEscape(event) {
  if (event.key === "Escape" && openNav.value) changeNav(false, true);
}

function submitIntegration() {
  if (!canRun.value || !prompt.value.trim() || !backend.value?.task_integration_available) return;
  taskGroup.value = true;
  diagnosticOpen.value = true;
  navigate("status", "result");
  runTask();
}

function runAll() {
  if (!canRun.value) return;
  taskGroup.value = true;
  diagnosticOpen.value = true;
  checkAll();
}

onMounted(() => {
  syncRoute();
  refresh();
  window.addEventListener("hashchange", syncRoute);
  window.addEventListener("keydown", closeOnEscape);
});
onBeforeUnmount(() => {
  window.removeEventListener("hashchange", syncRoute);
  window.removeEventListener("keydown", closeOnEscape);
});

return (_ctx, _cache) => {
  return (_openBlock(), _createElementBlock(_Fragment, null, [
    _createElementVNode("a", {
      class: "skip",
      href: "#main",
      onClick: _cache[0] || (_cache[0] = _withModifiers($event => (main.value?.focus()), ["prevent"]))
    }, "跳到工作区"),
    _createElementVNode("div", {
      class: _normalizeClass(["app-shell", { 'nav-open': openNav.value }])
    }, [
      _createElementVNode("aside", _hoisted_1, [
        _createElementVNode("div", _hoisted_2, [
          _cache[16] || (_cache[16] = _createElementVNode("a", {
            class: "brand",
            href: "#workspace"
          }, [
            _createElementVNode("span", { class: "brand-mark" }, [
              _createElementVNode("i", {
                class: "icon",
                "data-icon": "pointer",
                "aria-hidden": "true"
              })
            ]),
            _createElementVNode("span", null, "Anywhere")
          ], -1 /* CACHED */)),
          _createElementVNode("button", {
            ref_key: "navClose",
            ref: navClose,
            class: "icon-button rail-close",
            "aria-label": "关闭导航",
            title: "关闭导航",
            onClick: _cache[1] || (_cache[1] = $event => (changeNav(false, true)))
          }, [...(_cache[15] || (_cache[15] = [
            _createElementVNode("i", {
              class: "icon",
              "data-icon": "x"
            }, null, -1 /* CACHED */)
          ]))], 512 /* NEED_PATCH */)
        ]),
        _createVNode(RealismButton, {
          class: "new-task",
          icon: "plus",
          onClick: _cache[2] || (_cache[2] = $event => (openComposer()))
        }, {
          default: _withCtx(() => [...(_cache[17] || (_cache[17] = [
            _createTextVNode("新建任务 ", -1 /* CACHED */),
            _createElementVNode("i", {
              class: "icon end-icon",
              "data-icon": "arrow-up-right"
            }, null, -1 /* CACHED */)
          ]))]),
          _: 1 /* STABLE */
        }),
        _createElementVNode("nav", _hoisted_3, [
          (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(views), (label, route, index) => {
            return (_openBlock(), _createElementBlock("a", {
              key: route,
              href: '#' + route,
              "data-view": route,
              "aria-current": view.value === route ? 'page' : undefined
            }, [
              _createElementVNode("i", {
                class: "icon",
                "data-icon": ['layout-grid', 'file-text', 'activity'][index],
                "aria-hidden": "true"
              }, null, 8 /* PROPS */, _hoisted_5),
              _createTextVNode(_toDisplayString(label) + " ", 1 /* TEXT */),
              (route === 'drafts' && _unref(drafts).length)
                ? (_openBlock(), _createElementBlock("span", _hoisted_6, _toDisplayString(_unref(drafts).length), 1 /* TEXT */))
                : _createCommentVNode("v-if", true)
            ], 8 /* PROPS */, _hoisted_4))
          }), 128 /* KEYED_FRAGMENT */))
        ]),
        _createElementVNode("div", _hoisted_7, [
          _createElementVNode("a", _hoisted_8, [
            _cache[19] || (_cache[19] = _createElementVNode("span", { class: "rail-footer-icon" }, [
              _createElementVNode("i", {
                class: "icon",
                "data-icon": "shield-check"
              })
            ], -1 /* CACHED */)),
            _createElementVNode("span", null, [
              _cache[18] || (_cache[18] = _createElementVNode("strong", null, "本机保护", -1 /* CACHED */)),
              _createElementVNode("small", null, _toDisplayString(_unref(online) ? '单任务 · 无自动重试' : '等待后端'), 1 /* TEXT */)
            ]),
            _cache[20] || (_cache[20] = _createElementVNode("i", {
              class: "icon end-icon",
              "data-icon": "chevron-right"
            }, null, -1 /* CACHED */))
          ])
        ])
      ]),
      _createElementVNode("button", {
        class: "scrim",
        hidden: !openNav.value,
        "aria-label": "关闭导航",
        onClick: _cache[3] || (_cache[3] = $event => (changeNav(false, true)))
      }, null, 8 /* PROPS */, _hoisted_9),
      _createElementVNode("div", _hoisted_10, [
        _createElementVNode("header", _hoisted_11, [
          _createElementVNode("div", _hoisted_12, [
            _createElementVNode("button", {
              ref_key: "navOpen",
              ref: navOpen,
              class: "icon-button mobile-menu",
              "aria-label": "打开导航",
              title: "打开导航",
              "aria-controls": "rail",
              "aria-expanded": openNav.value,
              onClick: _cache[4] || (_cache[4] = $event => (changeNav(true)))
            }, [...(_cache[21] || (_cache[21] = [
              _createElementVNode("i", {
                class: "icon",
                "data-icon": "menu-2"
              }, null, -1 /* CACHED */)
            ]))], 8 /* PROPS */, _hoisted_13),
            _createElementVNode("span", _hoisted_14, _toDisplayString(_unref(views)[view.value]), 1 /* TEXT */)
          ]),
          _createElementVNode("div", _hoisted_15, [
            _createElementVNode("a", {
              href: "#status",
              class: "connection glass",
              id: "connection",
              "data-state": _unref(online) ? 'online' : _unref(statusAsked) ? 'offline' : 'waiting'
            }, [
              _cache[22] || (_cache[22] = _createElementVNode("span", { class: "connection-dot" }, null, -1 /* CACHED */)),
              _createElementVNode("span", _hoisted_17, _toDisplayString(connectionLabel.value), 1 /* TEXT */)
            ], 8 /* PROPS */, _hoisted_16),
            _cache[23] || (_cache[23] = _createElementVNode("a", {
              href: "#status",
              class: "icon-button settings-button",
              "aria-label": "运行设置",
              title: "运行设置"
            }, [
              _createElementVNode("i", {
                class: "icon",
                "data-icon": "settings"
              })
            ], -1 /* CACHED */))
          ])
        ]),
        _createElementVNode("main", {
          ref_key: "main",
          ref: main,
          id: "main",
          tabindex: "-1"
        }, [
          _createVNode(_Transition, {
            name: "pane",
            mode: "out-in",
            onAfterEnter: afterEnter
          }, {
            default: _withCtx(() => [
              (view.value === 'workspace')
                ? (_openBlock(), _createElementBlock("section", _hoisted_18, [
                    _createElementVNode("div", _hoisted_19, [
                      _cache[31] || (_cache[31] = _createElementVNode("div", {
                        class: "art",
                        "aria-hidden": "true"
                      }, null, -1 /* CACHED */)),
                      _createElementVNode("div", _hoisted_20, [
                        _cache[30] || (_cache[30] = _createElementVNode("div", { class: "intro" }, [
                          _createElementVNode("div", { class: "intro-brand" }, [
                            _createElementVNode("i", {
                              class: "icon",
                              "data-icon": "sparkles"
                            }),
                            _createTextVNode("Anywhere")
                          ]),
                          _createElementVNode("h1", { id: "workspace-title" }, "你想完成什么？")
                        ], -1 /* CACHED */)),
                        _createElementVNode("form", {
                          id: "composer",
                          class: "composer glass",
                          "aria-label": "任务编辑器",
                          onSubmit: _cache[7] || (_cache[7] = _withModifiers((...args) => (_unref(saveDraft) && _unref(saveDraft)(...args)), ["prevent"]))
                        }, [
                          _cache[25] || (_cache[25] = _createElementVNode("label", {
                            for: "prompt",
                            class: "visually-hidden"
                          }, "任务指令", -1 /* CACHED */)),
                          _withDirectives(_createElementVNode("textarea", {
                            ref_key: "textarea",
                            ref: textarea,
                            "onUpdate:modelValue": _cache[5] || (_cache[5] = $event => (_isRef(prompt) ? (prompt).value = $event : null)),
                            id: "prompt",
                            name: "prompt",
                            maxlength: "2000",
                            rows: "3",
                            placeholder: "例如，把这周的会议纪要整理成三条待办……",
                            "aria-describedby": "composer-state"
                          }, null, 512 /* NEED_PATCH */), [
                            [_vModelText, _unref(prompt)]
                          ]),
                          _createElementVNode("div", _hoisted_21, [
                            _createElementVNode("fieldset", _hoisted_22, [
                              _cache[24] || (_cache[24] = _createElementVNode("legend", { class: "visually-hidden" }, "任务模式", -1 /* CACHED */)),
                              (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(modes), (label, value) => {
                                return (_openBlock(), _createElementBlock("label", { key: value }, [
                                  _withDirectives(_createElementVNode("input", {
                                    "onUpdate:modelValue": _cache[6] || (_cache[6] = $event => (_isRef(mode) ? (mode).value = $event : null)),
                                    type: "radio",
                                    name: "mode",
                                    value: value
                                  }, null, 8 /* PROPS */, _hoisted_23), [
                                    [_vModelRadio, _unref(mode)]
                                  ]),
                                  _createElementVNode("span", null, [
                                    _createElementVNode("i", {
                                      class: "icon",
                                      "data-icon": value === 'guide' ? 'pointer' : 'device-desktop'
                                    }, null, 8 /* PROPS */, _hoisted_24),
                                    _createTextVNode(_toDisplayString(label), 1 /* TEXT */)
                                  ])
                                ]))
                              }), 128 /* KEYED_FRAGMENT */))
                            ]),
                            _createVNode(RealismButton, {
                              type: "submit",
                              id: "save-draft",
                              icon: "arrow-up",
                              disabled: !_unref(canSave),
                              primary: ""
                            }, {
                              default: _withCtx(() => [
                                _createTextVNode(_toDisplayString(_unref(editing) ? '更新草稿' : '保存草稿'), 1 /* TEXT */)
                              ]),
                              _: 1 /* STABLE */
                            }, 8 /* PROPS */, ["disabled"])
                          ])
                        ], 32 /* NEED_HYDRATION */),
                        _createElementVNode("div", _hoisted_25, [
                          _cache[27] || (_cache[27] = _createElementVNode("p", {
                            id: "composer-state",
                            role: "status"
                          }, "模型推理与桌面执行尚未接入。", -1 /* CACHED */)),
                          _createVNode(_Transition, { name: "pop" }, {
                            default: _withCtx(() => [
                              (_unref(prompt).trim() && _unref(backend)?.task_integration_available)
                                ? (_openBlock(), _createBlock(RealismButton, {
                                    key: 0,
                                    type: "button",
                                    id: "run-task",
                                    icon: "player-play",
                                    title: "在模拟环境中核对当前指令",
                                    disabled: !_unref(canRun),
                                    onClick: submitIntegration
                                  }, {
                                    default: _withCtx(() => [...(_cache[26] || (_cache[26] = [
                                      _createTextVNode("运行联调", -1 /* CACHED */)
                                    ]))]),
                                    _: 1 /* STABLE */
                                  }, 8 /* PROPS */, ["disabled"]))
                                : _createCommentVNode("v-if", true)
                            ]),
                            _: 1 /* STABLE */
                          }),
                          _createElementVNode("span", _hoisted_26, _toDisplayString(_unref(prompt).length) + " / 2000", 1 /* TEXT */)
                        ]),
                        _createElementVNode("section", _hoisted_27, [
                          _cache[29] || (_cache[29] = _createElementVNode("h2", { id: "examples-title" }, "快速开始", -1 /* CACHED */)),
                          _createElementVNode("div", _hoisted_28, [
                            (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(examples), ([kind, icon, title, detail, instruction]) => {
                              return (_openBlock(), _createElementBlock("button", {
                                key: kind,
                                type: "button",
                                class: "example",
                                onClick: $event => (openComposer({prompt: instruction}))
                              }, [
                                _createElementVNode("span", {
                                  class: _normalizeClass(["example-icon", kind])
                                }, [
                                  _createElementVNode("i", {
                                    class: "icon",
                                    "data-icon": icon
                                  }, null, 8 /* PROPS */, _hoisted_30)
                                ], 2 /* CLASS */),
                                _createElementVNode("span", null, [
                                  _createElementVNode("strong", null, _toDisplayString(title), 1 /* TEXT */),
                                  _createElementVNode("small", null, _toDisplayString(detail), 1 /* TEXT */)
                                ]),
                                _cache[28] || (_cache[28] = _createElementVNode("i", {
                                  class: "icon example-arrow",
                                  "data-icon": "arrow-up-right"
                                }, null, -1 /* CACHED */))
                              ], 8 /* PROPS */, _hoisted_29))
                            }), 128 /* KEYED_FRAGMENT */))
                          ])
                        ])
                      ])
                    ])
                  ]))
                : (view.value === 'drafts')
                  ? (_openBlock(), _createElementBlock("section", _hoisted_31, [
                      _createElementVNode("div", _hoisted_32, [
                        _cache[33] || (_cache[33] = _createElementVNode("h1", { id: "drafts-title" }, "任务草稿", -1 /* CACHED */)),
                        _createElementVNode("button", {
                          ref_key: "newDraft",
                          ref: newDraft,
                          class: "button glass",
                          onClick: _cache[8] || (_cache[8] = $event => (openComposer()))
                        }, [...(_cache[32] || (_cache[32] = [
                          _createElementVNode("i", {
                            class: "icon",
                            "data-icon": "plus"
                          }, null, -1 /* CACHED */),
                          _createTextVNode("新建任务", -1 /* CACHED */)
                        ]))], 512 /* NEED_PATCH */)
                      ]),
                      _createVNode(_TransitionGroup, {
                        name: "rows",
                        tag: "div",
                        id: "draft-items",
                        class: "list",
                        "aria-live": "polite"
                      }, {
                        default: _withCtx(() => [
                          (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(drafts), (entry) => {
                            return (_openBlock(), _createElementBlock("div", {
                              key: entry.id,
                              class: "list-row"
                            }, [
                              _createElementVNode("button", {
                                class: "draft-open",
                                onClick: $event => (openComposer(entry))
                              }, [
                                _createElementVNode("strong", null, _toDisplayString(entry.prompt), 1 /* TEXT */),
                                _createElementVNode("small", null, _toDisplayString(_unref(modes)[entry.mode]) + " · " + _toDisplayString(_unref(formatter).format(entry.updated)), 1 /* TEXT */)
                              ], 8 /* PROPS */, _hoisted_33),
                              _createElementVNode("button", {
                                class: "icon-button",
                                "aria-label": "删除草稿",
                                title: "删除草稿",
                                onClick: $event => (remove(entry.id))
                              }, [...(_cache[34] || (_cache[34] = [
                                _createElementVNode("i", {
                                  class: "icon",
                                  "data-icon": "trash"
                                }, null, -1 /* CACHED */)
                              ]))], 8 /* PROPS */, _hoisted_34)
                            ]))
                          }), 128 /* KEYED_FRAGMENT */))
                        ]),
                        _: 1 /* STABLE */
                      }),
                      (!_unref(drafts).length)
                        ? (_openBlock(), _createElementBlock("div", _hoisted_35, [...(_cache[35] || (_cache[35] = [
                            _createElementVNode("i", {
                              class: "icon",
                              "data-icon": "file-text"
                            }, null, -1 /* CACHED */),
                            _createElementVNode("h2", null, "还没有草稿", -1 /* CACHED */),
                            _createElementVNode("p", null, "保存后的任务将显示在这里。", -1 /* CACHED */)
                          ]))]))
                        : _createCommentVNode("v-if", true)
                    ]))
                  : (_openBlock(), _createElementBlock("section", _hoisted_36, [
                      _createElementVNode("div", _hoisted_37, [
                        _cache[37] || (_cache[37] = _createElementVNode("h1", { id: "status-title" }, "运行状态", -1 /* CACHED */)),
                        _createElementVNode("div", _hoisted_38, [
                          _createElementVNode("button", {
                            class: "icon-button",
                            "aria-label": "刷新状态",
                            title: "刷新状态",
                            disabled: _unref(refreshing) || Boolean(_unref(active)),
                            onClick: _cache[9] || (_cache[9] = (...args) => (_unref(refresh) && _unref(refresh)(...args)))
                          }, [...(_cache[36] || (_cache[36] = [
                            _createElementVNode("i", {
                              class: "icon",
                              "data-icon": "refresh"
                            }, null, -1 /* CACHED */)
                          ]))], 8 /* PROPS */, _hoisted_39),
                          _createVNode(RealismButton, {
                            id: "check-all",
                            icon: "activity",
                            busy: _unref(active) === 'all',
                            disabled: !_unref(canRun),
                            primary: "",
                            onClick: runAll
                          }, {
                            default: _withCtx(() => [
                              _createTextVNode(_toDisplayString(_unref(active) === 'all' ? '联调中…' : '全部联调'), 1 /* TEXT */)
                            ]),
                            _: 1 /* STABLE */
                          }, 8 /* PROPS */, ["busy", "disabled"])
                        ])
                      ]),
                      _createElementVNode("dl", _hoisted_40, [
                        (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(capabilityRows.value, ([label, value, available]) => {
                          return (_openBlock(), _createElementBlock("div", { key: label }, [
                            _createElementVNode("dt", null, _toDisplayString(label), 1 /* TEXT */),
                            _createElementVNode("dd", {
                              "data-flag": available ? 'pass' : undefined
                            }, _toDisplayString(value), 9 /* TEXT, PROPS */, _hoisted_41)
                          ]))
                        }), 128 /* KEYED_FRAGMENT */))
                      ]),
                      (_unref(suite).length || _unref(active) === 'all')
                        ? (_openBlock(), _createElementBlock("section", _hoisted_42, [
                            _cache[38] || (_cache[38] = _createElementVNode("h2", null, [
                              _createElementVNode("i", {
                                class: "icon",
                                "data-icon": "activity"
                              }),
                              _createTextVNode("全量联调")
                            ], -1 /* CACHED */)),
                            _createVNode(_TransitionGroup, {
                              name: "rows",
                              tag: "ul",
                              class: "list",
                              id: "suite-results",
                              "aria-live": "polite"
                            }, {
                              default: _withCtx(() => [
                                (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(suite), (row) => {
                                  return (_openBlock(), _createElementBlock("li", {
                                    key: row.title,
                                    class: "list-row"
                                  }, [
                                    _createElementVNode("div", null, [
                                      _createElementVNode("strong", null, _toDisplayString(row.title), 1 /* TEXT */),
                                      _createElementVNode("small", null, _toDisplayString(row.note), 1 /* TEXT */)
                                    ]),
                                    _createElementVNode("p", {
                                      "data-flag": row.status
                                    }, _toDisplayString(_unref(stateNames)[row.status]), 9 /* TEXT, PROPS */, _hoisted_43)
                                  ]))
                                }), 128 /* KEYED_FRAGMENT */))
                              ]),
                              _: 1 /* STABLE */
                            })
                          ]))
                        : _createCommentVNode("v-if", true),
                      _createElementVNode("section", _hoisted_44, [
                        _cache[39] || (_cache[39] = _createElementVNode("h2", { id: "guard-title" }, [
                          _createElementVNode("i", {
                            class: "icon",
                            "data-icon": "shield-check"
                          }),
                          _createTextVNode("循环保护")
                        ], -1 /* CACHED */)),
                        _createElementVNode("dl", _hoisted_45, [
                          (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(guardRows.value, ([label, value]) => {
                            return (_openBlock(), _createElementBlock("div", { key: label }, [
                              _createElementVNode("dt", null, _toDisplayString(label), 1 /* TEXT */),
                              _createElementVNode("dd", null, _toDisplayString(value), 1 /* TEXT */)
                            ]))
                          }), 128 /* KEYED_FRAGMENT */))
                        ])
                      ]),
                      _createElementVNode("section", _hoisted_46, [
                        _createElementVNode("div", _hoisted_47, [
                          _cache[42] || (_cache[42] = _createElementVNode("h2", { id: "assets-title" }, "模型资产", -1 /* CACHED */)),
                          _createElementVNode("div", _hoisted_48, [
                            _withDirectives(_createElementVNode("select", {
                              "onUpdate:modelValue": _cache[10] || (_cache[10] = $event => ((provider).value = $event)),
                              class: "provider-select",
                              "aria-label": "资产检查类型",
                              disabled: Boolean(_unref(active))
                            }, [...(_cache[40] || (_cache[40] = [
                              _createElementVNode("option", { value: "gguf" }, "GGUF", -1 /* CACHED */),
                              _createElementVNode("option", { value: "hf-lora" }, "HF + LoRA", -1 /* CACHED */)
                            ]))], 8 /* PROPS */, _hoisted_49), [
                              [_vModelSelect, provider.value]
                            ]),
                            _createVNode(RealismButton, {
                              id: "check-assets",
                              icon: "stack-2",
                              busy: _unref(active) === 'assets',
                              disabled: !_unref(canRun),
                              onClick: _cache[11] || (_cache[11] = $event => (_unref(checkAssets)(provider.value)))
                            }, {
                              default: _withCtx(() => [...(_cache[41] || (_cache[41] = [
                                _createTextVNode("检查文件", -1 /* CACHED */)
                              ]))]),
                              _: 1 /* STABLE */
                            }, 8 /* PROPS */, ["busy", "disabled"])
                          ])
                        ]),
                        _createElementVNode("p", _hoisted_50, _toDisplayString(_unref(assetNote)), 1 /* TEXT */),
                        _createElementVNode("ul", _hoisted_51, [
                          (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(assetResult)?.checks, (entry) => {
                            return (_openBlock(), _createElementBlock("li", {
                              key: entry.name,
                              class: "list-row"
                            }, [
                              _createElementVNode("div", null, [
                                _createElementVNode("strong", null, _toDisplayString(_unref(assetNames)[entry.name] || entry.name), 1 /* TEXT */),
                                _createElementVNode("small", null, _toDisplayString(_unref(explain)(entry.reason)), 1 /* TEXT */)
                              ]),
                              _createElementVNode("p", {
                                "data-flag": entry.status
                              }, _toDisplayString(_unref(stateNames)[entry.status]) + " · " + _toDisplayString(_unref(elapsed)(entry.duration_ms)), 9 /* TEXT, PROPS */, _hoisted_52)
                            ]))
                          }), 128 /* KEYED_FRAGMENT */))
                        ])
                      ]),
                      _createElementVNode("details", {
                        class: "diagnostics",
                        id: "diagnostics",
                        open: diagnosticOpen.value,
                        onToggle: _cache[14] || (_cache[14] = $event => (diagnosticOpen.value = $event.target.open))
                      }, [
                        _cache[46] || (_cache[46] = _createElementVNode("summary", null, [
                          _createElementVNode("span", null, [
                            _createElementVNode("i", {
                              class: "icon",
                              "data-icon": "activity"
                            }),
                            _createTextVNode("模拟诊断")
                          ]),
                          _createElementVNode("i", {
                            class: "icon",
                            "data-icon": "chevron-down"
                          })
                        ], -1 /* CACHED */)),
                        _createElementVNode("div", _hoisted_54, [
                          (taskGroup.value)
                            ? (_openBlock(), _createElementBlock("div", _hoisted_55, [
                                _createElementVNode("p", {
                                  ref_key: "taskMessage",
                                  ref: taskMessage,
                                  class: "muted",
                                  id: "task-result",
                                  "aria-live": "polite",
                                  tabindex: "-1"
                                }, _toDisplayString(_unref(taskNote)), 513 /* TEXT, NEED_PATCH */),
                                _createElementVNode("ul", _hoisted_56, [
                                  (_unref(taskResult))
                                    ? (_openBlock(), _createBlock(TraceResult, {
                                        key: 0,
                                        title: '当前指令 · ' + _unref(modes)[_unref(taskResult).mode],
                                        entry: _unref(taskResult)
                                      }, null, 8 /* PROPS */, ["title", "entry"]))
                                    : _createCommentVNode("v-if", true)
                                ])
                              ]))
                            : _createCommentVNode("v-if", true),
                          _cache[45] || (_cache[45] = _createElementVNode("p", { class: "muted" }, "固定样例 · 不加载模型", -1 /* CACHED */)),
                          _createElementVNode("form", {
                            id: "diagnostic-form",
                            class: "diagnostic-form",
                            onSubmit: _cache[13] || (_cache[13] = _withModifiers($event => (_unref(diagnose)(runs.value)), ["prevent"]))
                          }, [
                            _cache[44] || (_cache[44] = _createElementVNode("label", { for: "repeat" }, "次数", -1 /* CACHED */)),
                            _withDirectives(_createElementVNode("input", {
                              "onUpdate:modelValue": _cache[12] || (_cache[12] = $event => ((runs).value = $event)),
                              type: "number",
                              id: "repeat",
                              min: "1",
                              max: _unref(maxRuns),
                              required: "",
                              disabled: Boolean(_unref(active))
                            }, null, 8 /* PROPS */, _hoisted_57), [
                              [
                                _vModelText,
                                runs.value,
                                void 0,
                                { number: true }
                              ]
                            ]),
                            _createVNode(RealismButton, {
                              type: "submit",
                              id: "run-diagnostic",
                              icon: "player-play",
                              busy: _unref(active) === 'diagnostic',
                              disabled: !_unref(canRun) || !_unref(backend)?.simulation_available
                            }, {
                              default: _withCtx(() => [...(_cache[43] || (_cache[43] = [
                                _createTextVNode("运行诊断", -1 /* CACHED */)
                              ]))]),
                              _: 1 /* STABLE */
                            }, 8 /* PROPS */, ["busy", "disabled"])
                          ], 32 /* NEED_HYDRATION */),
                          _createElementVNode("p", _hoisted_58, _toDisplayString(_unref(diagnosticNote)), 1 /* TEXT */),
                          _createElementVNode("ul", _hoisted_59, [
                            (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(_unref(diagnosticResult)?.results, (entry, index) => {
                              return (_openBlock(), _createBlock(TraceResult, {
                                key: index,
                                title: '模拟任务 ' + (index + 1),
                                entry: entry
                              }, null, 8 /* PROPS */, ["title", "entry"]))
                            }), 128 /* KEYED_FRAGMENT */))
                          ])
                        ])
                      ], 40 /* PROPS, NEED_HYDRATION */, _hoisted_53)
                    ]))
            ]),
            _: 1 /* STABLE */
          })
        ], 512 /* NEED_PATCH */),
        _cache[47] || (_cache[47] = _createElementVNode("footer", { class: "environment" }, [
          _createElementVNode("span", null, [
            _createElementVNode("span", { class: "mini-dot" }),
            _createTextVNode("Anywhere 工作区")
          ]),
          _createElementVNode("a", { href: "#status" }, [
            _createElementVNode("i", {
              class: "icon",
              "data-icon": "shield-check"
            }),
            _createTextVNode(" 本机保护")
          ])
        ], -1 /* CACHED */))
      ])
    ], 2 /* CLASS */),
    _createVNode(_Transition, { name: "pop" }, {
      default: _withCtx(() => [
        (_unref(notice))
          ? (_openBlock(), _createElementBlock("div", _hoisted_60, _toDisplayString(_unref(notice)), 1 /* TEXT */))
          : _createCommentVNode("v-if", true)
      ]),
      _: 1 /* STABLE */
    })
  ], 64 /* STABLE_FRAGMENT */))
}
}

}