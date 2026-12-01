import React, { useMemo, useState } from "react";
import {
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { radii } from "@/constants/colors";

export type MentionOption =
  | { kind: "user"; id: number; name: string; isActive?: boolean }
  | { kind: "group"; name: string };

type Props = {
  value: string;
  onChangeText: (value: string) => void;
  options: MentionOption[];
  loading?: boolean;
  placeholder?: string;
  placeholderTextColor?: string;
  multiline?: boolean;
  numberOfLines?: number;
  textAlignVertical?: TextInputProps["textAlignVertical"];
  style?: StyleProp<TextStyle>;
  testID: string;
  hint: string;
  loadingLabel: string;
  noResultsLabel: string;
  groupLabel: string;
};

export function MentionTextInput({
  value,
  onChangeText,
  options,
  loading = false,
  placeholder,
  placeholderTextColor,
  multiline,
  numberOfLines,
  textAlignVertical,
  style,
  testID,
  hint,
  loadingLabel,
  noResultsLabel,
  groupLabel,
}: Props) {
  const colors = useColors();
  const [cursor, setCursor] = useState(value.length);
  const [mentionStart, setMentionStart] = useState<number | null>(null);
  const [mentionQuery, setMentionQuery] = useState("");
  const matchingOptions = useMemo(() => {
    const query = mentionQuery.trim().toLocaleLowerCase();
    return options
      .filter((option) => option.kind === "group" || option.isActive !== false)
      .filter((option) => option.name.toLocaleLowerCase().includes(query))
      .slice(0, 6);
  }, [mentionQuery, options]);

  const updateMention = (text: string, position: number) => {
    const match = text.slice(0, position).match(/@([^\s@#]*)$/);
    if (!match) {
      setMentionStart(null);
      setMentionQuery("");
      return;
    }
    setMentionStart(position - match[0].length);
    setMentionQuery(match[1]);
  };

  const selectOption = (option: MentionOption) => {
    if (mentionStart === null) return;
    const tag = `@[${option.name}] `;
    const nextCursor = mentionStart + tag.length;
    onChangeText(`${value.slice(0, mentionStart)}${tag}${value.slice(cursor)}`);
    setCursor(nextCursor);
    setMentionStart(null);
    setMentionQuery("");
  };

  return (
    <View>
      <TextInput
        testID={testID}
        style={style}
        value={value}
        selection={{ start: cursor, end: cursor }}
        onChangeText={(text) => {
          const nextCursor = cursor >= value.length ? text.length : Math.min(cursor, text.length);
          setCursor(nextCursor);
          onChangeText(text);
          updateMention(text, nextCursor);
        }}
        onSelectionChange={(event) => {
          const nextCursor = event.nativeEvent.selection.start;
          setCursor(nextCursor);
          updateMention(value, nextCursor);
        }}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        multiline={multiline}
        numberOfLines={numberOfLines}
        textAlignVertical={textAlignVertical}
      />
      <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 4 }}>{hint}</Text>
      {mentionStart !== null && (
        <View
          testID={`${testID}-mention-options`}
          style={{
            maxHeight: 230,
            marginTop: 6,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radii.card,
            overflow: "hidden",
            backgroundColor: colors.card,
          }}
        >
          {loading ? (
            <Text style={{ padding: 12, fontSize: 12, color: colors.mutedForeground }}>{loadingLabel}</Text>
          ) : matchingOptions.length === 0 ? (
            <Text style={{ padding: 12, fontSize: 12, color: colors.mutedForeground }}>{noResultsLabel}</Text>
          ) : matchingOptions.map((option) => (
            <TouchableOpacity
              key={option.kind === "user" ? `user:${option.id}` : `group:${option.name}`}
              testID={`${testID}-mention-${option.kind}-${option.name}`}
              accessibilityRole="button"
              onPress={() => selectOption(option)}
              style={{
                minHeight: 44,
                flexDirection: "row",
                alignItems: "center",
                gap: 9,
                paddingHorizontal: 11,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
              }}
            >
              <Feather
                name={option.kind === "group" ? "users" : "user"}
                size={15}
                color={option.kind === "group" ? colors.accent : colors.primary}
              />
              <Text style={{ flex: 1, color: colors.foreground, fontSize: 14 }}>{option.name}</Text>
              {option.kind === "group" && (
                <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>{groupLabel}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}
