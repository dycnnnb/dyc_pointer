import { toDisplayString as _toDisplayString, createElementVNode as _createElementVNode, unref as _unref, createTextVNode as _createTextVNode, renderList as _renderList, Fragment as _Fragment, openBlock as _openBlock, createElementBlock as _createElementBlock, createCommentVNode as _createCommentVNode } from "/vue/runtime.js"

const _hoisted_1 = { class: "list-row diagnostic-row" }
const _hoisted_2 = ["data-flag"]
const _hoisted_3 = { class: "node-trace" }
const _hoisted_4 = ["title", "data-flag"]
const _hoisted_5 = { key: 0 }
const _hoisted_6 = { key: 1 }

import {computed} from "/vue/runtime.js";
import {elapsed, explain, nodeNames, stateNames} from "./labels.js";


export default {
  __name: 'TraceResult',
  props: {title: String, entry: Object},
  setup(__props) {

const props = __props;
const detail = computed(() => props.entry.first_issue
  ? `${nodeNames[props.entry.first_issue] ?? props.entry.first_issue}：${explain(props.entry.reason)}`
  : explain(props.entry.reason));

return (_ctx, _cache) => {
  return (_openBlock(), _createElementBlock("li", _hoisted_1, [
    _createElementVNode("div", null, [
      _createElementVNode("strong", null, _toDisplayString(__props.title), 1 /* TEXT */),
      _createElementVNode("small", null, _toDisplayString(detail.value), 1 /* TEXT */)
    ]),
    _createElementVNode("p", {
      "data-flag": __props.entry.status
    }, _toDisplayString(_unref(stateNames)[__props.entry.status]) + " · " + _toDisplayString(_unref(elapsed)(__props.entry.elapsed_ms)), 9 /* TEXT, PROPS */, _hoisted_2),
    _createElementVNode("details", _hoisted_3, [
      _cache[0] || (_cache[0] = _createElementVNode("summary", null, [
        _createTextVNode("节点日志 "),
        _createElementVNode("i", {
          class: "icon",
          "data-icon": "chevron-down",
          "aria-hidden": "true"
        })
      ], -1 /* CACHED */)),
      _createElementVNode("ol", null, [
        (_openBlock(true), _createElementBlock(_Fragment, null, _renderList(__props.entry.nodes, (node, index) => {
          return (_openBlock(), _createElementBlock("li", {
            key: index,
            title: node.reason,
            "data-flag": node.status
          }, [
            (node.step !== null)
              ? (_openBlock(), _createElementBlock("span", _hoisted_5, "步骤 " + _toDisplayString(node.step) + " · ", 1 /* TEXT */))
              : _createCommentVNode("v-if", true),
            _createTextVNode(_toDisplayString(_unref(nodeNames)[node.node] || node.node) + " · " + _toDisplayString(_unref(stateNames)[node.status]) + " · " + _toDisplayString(_unref(elapsed)(node.elapsed_ms)) + " ", 1 /* TEXT */),
            (node.screen_point)
              ? (_openBlock(), _createElementBlock("span", _hoisted_6, " · (" + _toDisplayString(node.screen_point.join(", ")) + ")", 1 /* TEXT */))
              : _createCommentVNode("v-if", true)
          ], 8 /* PROPS */, _hoisted_4))
        }), 128 /* KEYED_FRAGMENT */))
      ])
    ])
  ]))
}
}

}