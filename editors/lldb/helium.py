"""Shows Helium's strings, lists and enums in lldb the way they are written.

    (lldb) command script import editors/lldb/helium.py

Build the program with `helium build --debug` first.
"""

import lldb

MOST = 200  # bytes or items


def string_summary(value, _):
    value = value.GetNonSyntheticValue()
    length = value.GetChildMemberWithName("len").GetValueAsSigned()
    address = value.GetChildMemberWithName("ptr").GetValueAsUnsigned()
    if length == 0:
        return '""'
    error = lldb.SBError()
    data = value.GetProcess().ReadMemory(address, min(max(length, 0), MOST), error)
    if length < 0 or error.Fail():
        return "(not set yet)"
    text = data.decode("utf-8", "replace").replace("\\", "\\\\").replace('"', '\\"')
    text = text.replace("\n", "\\n").replace("\t", "\\t").replace("\r", "\\r").replace("\0", "\\0")
    return f'"{text}"' + ("..." if length > MOST else "")


def list_summary(value, _):
    length = value.GetNonSyntheticValue().GetChildMemberWithName("len").GetValueAsSigned()
    return f"{length} item" + ("" if length == 1 else "s")


class ListItems:
    """The children of a `list<T>`: its items."""

    def __init__(self, value, _):
        self.value = value

    def update(self):
        self.length = max(self.value.GetChildMemberWithName("len").GetValueAsSigned(), 0)
        self.data = self.value.GetChildMemberWithName("ptr")
        self.item = self.data.GetType().GetPointeeType()
        return False

    def num_children(self):
        return min(self.length, MOST)

    def has_children(self):
        return True

    def get_child_index(self, name):
        return int(name.strip("[]"))

    def get_child_at_index(self, index):
        address = index * self.item.GetByteSize()
        return self.data.CreateChildAtOffset(f"[{index}]", address, self.item)


def is_enum(type, _):
    fields = [field.GetName() for field in type.GetCanonicalType().get_fields_array()]
    return fields == ["variant", "values"]


def enum_summary(value, _):
    return value.GetNonSyntheticValue().GetChildMemberWithName("variant").GetValue()


class EnumValues:
    """The children of an enum: the values of its current variant."""

    def __init__(self, value, _):
        self.value = value

    def update(self):
        name = self.value.GetChildMemberWithName("variant").GetValue()
        self.fields = self.value.GetChildMemberWithName("values").GetChildMemberWithName(name or "")
        return False

    def num_children(self):
        return self.fields.GetNumChildren() if self.fields.IsValid() else 0

    def has_children(self):
        return self.num_children() > 0

    def get_child_index(self, name):
        return self.fields.GetIndexOfChildWithName(name)

    def get_child_at_index(self, index):
        return self.fields.GetChildAtIndex(index)


def __lldb_init_module(debugger, _):
    for command in (
        "type summary add -w helium -F {0}.string_summary string",
        "type summary add -w helium -e -x -F {0}.list_summary '^list<.*>( \\*)?$'",
        "type synthetic add -w helium -x -l {0}.ListItems '^list<.*>( \\*)?$'",
        "type summary add -w helium -e -F {0}.enum_summary --recognizer-function {0}.is_enum",
        "type synthetic add -w helium -l {0}.EnumValues --recognizer-function {0}.is_enum",
        "type category enable helium",
    ):
        debugger.HandleCommand(command.format(__name__))
